import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, conflict, notFound, parseId } from '../errors.js';
import { claimBed } from './beds.js';

import { dateOnly } from '../time.js';
import { id, optionalText, text, ymd } from '../validation.js';

export const admissionsRouter = Router();

const include = {
  patient: { select: { id: true, uhid: true, fullName: true, phone: true, gender: true, age: true, dateOfBirth: true } },
  doctor: { include: { department: true } },
  bed: { include: { ward: true } },
  bill: { include: { items: { orderBy: { id: 'asc' as const } }, payments: { orderBy: { id: 'asc' as const } } } },
  discharge: true,
} as const;

admissionsRouter.get('/', async (req, res) => {
  const where: Prisma.AdmissionWhereInput = {};
  if (req.query.status) where.status = z.enum(['ADMITTED', 'DISCHARGED']).parse(req.query.status);
  const q = String(req.query.q ?? '').trim();
  if (q) where.patient = { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { uhid: { contains: q, mode: 'insensitive' } }] };
  const data = await prisma.admission.findMany({
    where,
    orderBy: { admittedAt: 'desc' },
    take: 200,
    include: { patient: include.patient, doctor: include.doctor, bed: include.bed, bill: { select: { id: true, total: true, balance: true, paymentStatus: true } } },
  });
  res.json({ data });
});

admissionsRouter.get('/:id', async (req, res) => {
  const adm = await prisma.admission.findUnique({ where: { id: parseId(req.params.id) }, include });
  if (!adm) throw notFound('Admission');
  res.json(adm);
});

const createSchema = z.object({
  patientId: id,
  doctorId: id,
  reason: text(500),
  bedId: id.optional().nullable(),
  admittedAt: z.coerce.date().optional(),
});

admissionsRouter.post('/', requireRole('ADMIN', 'RECEPTION', 'NURSE'), async (req, res) => {
  const input = createSchema.parse(req.body);
  try {
    const admission = await prisma.$transaction(async (tx) => {
      if (!(await tx.patient.findUnique({ where: { id: input.patientId } }))) throw notFound('Patient');
      if (!(await tx.doctor.findUnique({ where: { id: input.doctorId } }))) throw notFound('Doctor');
      if (await tx.admission.findFirst({ where: { patientId: input.patientId, status: 'ADMITTED' } })) {
        throw conflict('ALREADY_ADMITTED', 'This patient is already admitted');
      }
      if (input.bedId) await claimBed(tx, input.bedId);
      const adm = await tx.admission.create({ data: { ...input, bedId: input.bedId ?? null } });
      // Every admission gets its own bill, opened at admission time.
      const bill = await tx.bill.create({ data: { billNo: `TMP-${randomUUID()}`, patientId: input.patientId, admissionId: adm.id } });
      await tx.bill.update({ where: { id: bill.id }, data: { billNo: `BILL-${String(bill.id).padStart(6, '0')}` } });
      return tx.admission.findUniqueOrThrow({ where: { id: adm.id }, include });
    });
    res.status(201).json(admission);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw conflict('ALREADY_ADMITTED', 'This patient or bed already has an active admission');
    }
    throw e;
  }
});

// Allocate a bed to an admitted patient, or move them; the old bed is freed.
admissionsRouter.post('/:id/bed', requireRole('ADMIN', 'RECEPTION', 'NURSE'), async (req, res) => {
  const admissionId = parseId(req.params.id);
  const { bedId } = z.object({ bedId: id }).parse(req.body);
  const result = await prisma.$transaction(async (tx) => {
    // Lock the admission first, as discharge does, so a move and a discharge
    // (or two moves) run one after the other and see each other's result.
    const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "Admission" WHERE id = ${admissionId} FOR UPDATE`;
    if (rows.length === 0) throw notFound('Admission');
    const adm = await tx.admission.findUniqueOrThrow({ where: { id: admissionId } });
    if (adm.status !== 'ADMITTED') throw conflict('NOT_ADMITTED', 'Patient is already discharged');
    if (adm.bedId === bedId) throw conflict('SAME_BED', 'Patient is already in this bed');
    await claimBed(tx, bedId);
    if (adm.bedId) await tx.bed.update({ where: { id: adm.bedId }, data: { status: 'AVAILABLE' } });
    await tx.admission.update({ where: { id: admissionId }, data: { bedId } });
    return tx.admission.findUniqueOrThrow({ where: { id: admissionId }, include });
  });
  res.json(result);
});

const dischargeSchema = z.object({
  finalDiagnosis: text(1000),
  summary: text(4000),
  advice: optionalText(),
  followUpDate: ymd.optional().nullable(),
  override: z.object({ reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500) }).optional(),
});

admissionsRouter.post('/:id/discharge', requireRole('ADMIN', 'DOCTOR', 'RECEPTION'), async (req, res) => {
  const admissionId = parseId(req.params.id);
  const input = dischargeSchema.parse(req.body);
  if (input.override && req.user!.role !== 'ADMIN') {
    throw new HttpError(403, 'FORBIDDEN', 'Only an Admin can discharge with dues pending');
  }
  const result = await prisma.$transaction(async (tx) => {
    // Lock the admission and its bill so a payment or second discharge cannot race this one.
    const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "Admission" WHERE id = ${admissionId} FOR UPDATE`;
    if (rows.length === 0) throw notFound('Admission');
    await tx.$queryRaw`SELECT id FROM "Bill" WHERE "admissionId" = ${admissionId} FOR UPDATE`;
    const adm = await tx.admission.findUniqueOrThrow({ where: { id: admissionId }, include: { bill: true } });
    if (adm.status !== 'ADMITTED') throw conflict('ALREADY_DISCHARGED', 'This patient is already discharged');

    const balance = Number(adm.bill?.balance ?? 0);
    if (balance > 0 && !input.override) {
      throw conflict('OUTSTANDING_BALANCE', `Settle the outstanding balance of ₹${balance.toFixed(2)} before discharge`, { balance });
    }
    const overrideUsed = balance > 0;
    const now = new Date();
    await tx.discharge.create({
      data: {
        admissionId,
        dischargedAt: now,
        finalDiagnosis: input.finalDiagnosis,
        summary: input.summary,
        advice: input.advice,
        followUpDate: input.followUpDate ? dateOnly(input.followUpDate) : null,
        overrideUsed,
        overrideReason: overrideUsed ? input.override!.reason : null,
        balanceAtDischarge: balance,
        dischargedById: req.user!.id,
      },
    });
    await tx.admission.update({ where: { id: admissionId }, data: { status: 'DISCHARGED', dischargedAt: now } });
    if (adm.bedId) await tx.bed.update({ where: { id: adm.bedId }, data: { status: 'AVAILABLE' } });
    await tx.auditLog.create({
      data: {
        userId: req.user!.id,
        action: overrideUsed ? 'DISCHARGE_OVERRIDE' : 'DISCHARGE',
        entity: 'Admission',
        entityId: admissionId,
        details: overrideUsed ? { reason: input.override!.reason, balance } : { balance },
      },
    });
    return tx.admission.findUniqueOrThrow({ where: { id: admissionId }, include });
  });
  res.json(result);
});

