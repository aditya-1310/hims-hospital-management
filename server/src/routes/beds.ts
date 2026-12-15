import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { requireRole } from '../auth.js';
import { conflict, notFound, parseId } from '../errors.js';
import { id, money, text } from '../validation.js';

export const wardsRouter = Router();
export const bedsRouter = Router();

const activeAdmission = {
  where: { status: 'ADMITTED' as const },
  select: { id: true, admittedAt: true, patient: { select: { id: true, uhid: true, fullName: true } } },
};

wardsRouter.get('/', async (_req, res) => {
  res.json(
    await prisma.ward.findMany({
      orderBy: { name: 'asc' },
      include: { beds: { orderBy: { bedNumber: 'asc' }, include: { admissions: activeAdmission } } },
    }),
  );
});

wardsRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const input = z.object({ name: text(80), type: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']), dailyRate: money }).parse(req.body);
  res.status(201).json(await prisma.ward.create({ data: input }));
});

wardsRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  const input = z.object({ name: text(80).optional(), dailyRate: money.optional() }).parse(req.body);
  res.json(await prisma.ward.update({ where: { id: parseId(req.params.id) }, data: input }));
});

wardsRouter.post('/:id/beds', requireRole('ADMIN'), async (req, res) => {
  const wardId = parseId(req.params.id);
  const { bedNumber } = z.object({ bedNumber: text(20) }).parse(req.body);
  if (!(await prisma.ward.findUnique({ where: { id: wardId } }))) throw notFound('Ward');
  res.status(201).json(await prisma.bed.create({ data: { wardId, bedNumber } }));
});

bedsRouter.get('/', async (req, res) => {
  const where: Prisma.BedWhereInput = {};
  if (req.query.status) where.status = z.enum(['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE']).parse(req.query.status);
  if (req.query.wardId) where.wardId = id.parse(req.query.wardId);
  res.json(
    await prisma.bed.findMany({
      where,
      orderBy: [{ wardId: 'asc' }, { bedNumber: 'asc' }],
      include: { ward: true, admissions: activeAdmission },
    }),
  );
});

// Housekeeping states only. OCCUPIED is set and cleared by admission/discharge.
bedsRouter.patch('/:id/status', requireRole('ADMIN', 'NURSE', 'RECEPTION'), async (req, res) => {
  const bedId = parseId(req.params.id);
  const { status } = z.object({ status: z.enum(['AVAILABLE', 'CLEANING', 'MAINTENANCE']) }).parse(req.body);
  const { count } = await prisma.bed.updateMany({ where: { id: bedId, status: { not: 'OCCUPIED' } }, data: { status } });
  if (count === 0) {
    if (!(await prisma.bed.findUnique({ where: { id: bedId } }))) throw notFound('Bed');
    throw conflict('BED_OCCUPIED', 'An occupied bed is released only by discharging or moving the patient');
  }
  res.json(await prisma.bed.findUnique({ where: { id: bedId }, include: { ward: true } }));
});

// Atomically take an AVAILABLE bed. Postgres re-checks the WHERE clause after
// any concurrent update commits, so two requests can never both win.
export async function claimBed(tx: Tx, bedId: number) {
  const { count } = await tx.bed.updateMany({ where: { id: bedId, status: 'AVAILABLE' }, data: { status: 'OCCUPIED' } });
  if (count === 0) {
    const bed = await tx.bed.findUnique({ where: { id: bedId }, include: { ward: true } });
    if (!bed) throw notFound('Bed');
    throw conflict('BED_UNAVAILABLE', `Bed ${bed.bedNumber} is ${bed.status.toLowerCase()} and cannot be allocated`);
  }
}
