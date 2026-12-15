import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { badRequest, notFound, parseId } from '../errors.js';
import { dateOnly } from '../time.js';
import { optionalText, phone, text, ymd } from '../validation.js';

export const patientsRouter = Router();

const base = z.object({
  fullName: text(120),
  dateOfBirth: ymd.optional().nullable(),
  age: z.coerce.number().int().min(0).max(130).optional().nullable(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  phone,
  address: text(300),
  emergencyContactName: text(120),
  emergencyContactPhone: phone,
});
const createSchema = base.refine((p) => p.dateOfBirth || p.age != null, {
  message: 'Enter age or date of birth',
  path: ['age'],
});
const updateSchema = base.partial();

function toData(p: z.infer<typeof updateSchema>) {
  const { dateOfBirth, ...rest } = p;
  return { ...rest, ...(dateOfBirth !== undefined && { dateOfBirth: dateOfBirth ? dateOnly(dateOfBirth) : null }) };
}

patientsRouter.get('/', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = 20;
  const where: Prisma.PatientWhereInput = q
    ? { OR: [{ uhid: { contains: q, mode: 'insensitive' } }, { fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] }
    : {};
  const [data, total] = await Promise.all([
    prisma.patient.findMany({
      where,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { admissions: { where: { status: 'ADMITTED' }, select: { id: true } } },
    }),
    prisma.patient.count({ where }),
  ]);
  res.json({ data, total, page, pageSize });
});

patientsRouter.post('/', requireRole('ADMIN', 'RECEPTION'), async (req, res) => {
  const input = createSchema.parse(req.body);
  // UHID comes from the database id, so it is unique and sequential.
  const patient = await prisma.$transaction(async (tx) => {
    const created = await tx.patient.create({ data: { ...toData(input), uhid: `TMP-${randomUUID()}` } as Prisma.PatientUncheckedCreateInput });
    return tx.patient.update({ where: { id: created.id }, data: { uhid: `UHID-${String(created.id).padStart(6, '0')}` } });
  });
  res.status(201).json(patient);
});

patientsRouter.get('/:id', async (req, res) => {
  const patient = await prisma.patient.findUnique({
    where: { id: parseId(req.params.id) },
    include: {
      appointments: { orderBy: [{ date: 'desc' }, { timeSlot: 'desc' }], include: { doctor: { include: { department: true } }, consultation: true } },
      admissions: { orderBy: { admittedAt: 'desc' }, include: { doctor: true, bed: { include: { ward: true } }, discharge: true } },
      bills: { orderBy: { id: 'desc' } },
    },
  });
  if (!patient) throw notFound('Patient');
  res.json(patient);
});

patientsRouter.patch('/:id', requireRole('ADMIN', 'RECEPTION'), async (req, res) => {
  const id = parseId(req.params.id);
  const input = updateSchema.parse(req.body);
  const current = await prisma.patient.findUnique({ where: { id } });
  if (!current) throw notFound('Patient');
  const dob = input.dateOfBirth !== undefined ? input.dateOfBirth : current.dateOfBirth;
  const age = input.age !== undefined ? input.age : current.age;
  if (!dob && age == null) throw badRequest('AGE_REQUIRED', 'Enter age or date of birth', [{ field: 'age', message: 'Enter age or date of birth' }]);
  res.json(await prisma.patient.update({ where: { id }, data: toData(input) }));
});
