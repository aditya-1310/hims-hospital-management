import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { badRequest, conflict, notFound, parseId } from '../errors.js';
import { dateOnly, todayIST } from '../time.js';
import { id, money, text } from '../validation.js';

export const usersRouter = Router();
export const ratesRouter = Router();
export const auditRouter = Router();
export const dashboardRouter = Router();

const ROLES = ['ADMIN', 'RECEPTION', 'DOCTOR', 'NURSE', 'BILLING'] as const;
const publicUser = { id: true, name: true, email: true, role: true, active: true, createdAt: true, doctor: { select: { id: true, name: true } } } as const;

usersRouter.use(requireRole('ADMIN'));
usersRouter.get('/', async (_req, res) => {
  res.json(await prisma.user.findMany({ orderBy: { id: 'asc' }, select: publicUser }));
});
usersRouter.post('/', async (req, res) => {
  const input = z
    .object({
      name: text(120),
      email: z.string().trim().toLowerCase().email(),
      password: z.string().min(8, 'At least 8 characters').max(200),
      role: z.enum(ROLES),
      doctorId: id.optional().nullable(),
    })
    .parse(req.body);
  if (input.doctorId && input.role !== 'DOCTOR') throw badRequest('INVALID_LINK', 'Only DOCTOR users can be linked to a doctor profile');
  if (input.doctorId) {
    const doc = await prisma.doctor.findUnique({ where: { id: input.doctorId } });
    if (!doc) throw notFound('Doctor');
    if (doc.userId) throw conflict('DOCTOR_ALREADY_LINKED', 'This doctor profile already has a login');
  }
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { name: input.name, email: input.email, role: input.role, passwordHash: await bcrypt.hash(input.password, 10) },
    });
    if (input.doctorId) {
      const { count } = await tx.doctor.updateMany({ where: { id: input.doctorId, userId: null }, data: { userId: u.id } });
      if (count === 0) throw conflict('DOCTOR_ALREADY_LINKED', 'This doctor profile already has a login');
    }
    return tx.user.findUniqueOrThrow({ where: { id: u.id }, select: publicUser });
  });
  res.status(201).json(user);
});
usersRouter.patch('/:id', async (req, res) => {
  const userId = parseId(req.params.id);
  const input = z.object({ active: z.boolean().optional(), role: z.enum(ROLES).optional() }).parse(req.body);
  if (userId === req.user!.id && (input.active === false || (input.role && input.role !== 'ADMIN'))) {
    throw badRequest('SELF_LOCKOUT', 'You cannot deactivate or demote your own account');
  }
  if (!(await prisma.user.findUnique({ where: { id: userId } }))) throw notFound('User');
  const user = await prisma.$transaction(async (tx) => {
    // A user who is no longer a Doctor stops speaking for a doctor profile.
    if (input.role && input.role !== 'DOCTOR') await tx.doctor.updateMany({ where: { userId }, data: { userId: null } });
    return tx.user.update({ where: { id: userId }, data: input, select: publicUser });
  });
  res.json(user);
});

ratesRouter.get('/', async (_req, res) => {
  res.json(await prisma.chargeRate.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] }));
});
ratesRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const input = z
    .object({
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Letters, digits, - and _ only'),
      name: text(120),
      category: z.enum(['CONSULTATION', 'ROOM', 'PROCEDURE', 'LAB', 'PHARMACY', 'OTHER']),
      unitPrice: money,
    })
    .parse(req.body);
  res.status(201).json(await prisma.chargeRate.create({ data: input }));
});
ratesRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  const input = z.object({ name: text(120).optional(), unitPrice: money.optional() }).parse(req.body);
  res.json(await prisma.chargeRate.update({ where: { id: parseId(req.params.id) }, data: input }));
});

auditRouter.get('/', requireRole('ADMIN'), async (_req, res) => {
  res.json(await prisma.auditLog.findMany({ orderBy: { id: 'desc' }, take: 200 }));
});

dashboardRouter.get('/', async (_req, res) => {
  const [totalPatients, todaysAppointments, bedGroups, activeAdmissions, dues] = await Promise.all([
    prisma.patient.count(),
    prisma.appointment.count({ where: { date: dateOnly(todayIST()), status: { not: 'CANCELLED' } } }),
    prisma.bed.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.admission.count({ where: { status: 'ADMITTED' } }),
    prisma.bill.aggregate({ where: { balance: { gt: 0 } }, _sum: { balance: true }, _count: { _all: true } }),
  ]);
  const beds = { AVAILABLE: 0, OCCUPIED: 0, CLEANING: 0, MAINTENANCE: 0 };
  for (const g of bedGroups) beds[g.status] = g._count._all;
  res.json({
    totalPatients,
    todaysAppointments,
    beds,
    activeAdmissions,
    pendingDues: Number(dues._sum.balance ?? 0),
    billsWithDues: dues._count._all,
  });
});
