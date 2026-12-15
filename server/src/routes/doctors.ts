import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { badRequest, notFound, parseId } from '../errors.js';
import { dateOnly, isPastSlot, slotsFor } from '../time.js';
import { hhmm, id, money, phone, text, ymd } from '../validation.js';

export const doctorsRouter = Router();
export const departmentsRouter = Router();

departmentsRouter.get('/', async (_req, res) => {
  res.json(await prisma.department.findMany({ orderBy: { name: 'asc' } }));
});
departmentsRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const { name } = z.object({ name: text(80) }).parse(req.body);
  res.status(201).json(await prisma.department.create({ data: { name } }));
});

const doctorSchema = z
  .object({
    name: text(120),
    departmentId: id,
    speciality: text(120),
    phone: phone.optional().nullable(),
    availableDays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day'),
    startTime: hhmm,
    endTime: hhmm,
    slotMinutes: z.coerce.number().int().min(5).max(120).default(15),
    consultationFee: money,
    active: z.boolean().optional(),
  })
  .refine((d) => d.startTime < d.endTime, { message: 'End time must be after start time', path: ['endTime'] });

doctorsRouter.get('/', async (_req, res) => {
  res.json(await prisma.doctor.findMany({ orderBy: { name: 'asc' }, include: { department: true } }));
});

doctorsRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  const input = doctorSchema.parse(req.body);
  res.status(201).json(await prisma.doctor.create({ data: input, include: { department: true } }));
});

doctorsRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  const doctorId = parseId(req.params.id);
  const current = await prisma.doctor.findUnique({ where: { id: doctorId } });
  if (!current) throw notFound('Doctor');
  const input = doctorSchema.parse({ ...current, consultationFee: Number(current.consultationFee), ...req.body });
  const { name, departmentId, speciality, phone: ph, availableDays, startTime, endTime, slotMinutes, consultationFee, active } = input;
  res.json(
    await prisma.doctor.update({
      where: { id: doctorId },
      data: { name, departmentId, speciality, phone: ph, availableDays, startTime, endTime, slotMinutes, consultationFee, active },
      include: { department: true },
    }),
  );
});

// Every slot in the doctor's hours for a date, with whether it is still free.
doctorsRouter.get('/:id/slots', async (req, res) => {
  const doctor = await prisma.doctor.findUnique({ where: { id: parseId(req.params.id) } });
  if (!doctor) throw notFound('Doctor');
  const date = ymd.parse(req.query.date);
  if (!doctor.availableDays.includes(dateOnly(date).getUTCDay())) {
    res.json([]);
    return;
  }
  const taken = await prisma.appointment.findMany({
    where: { doctorId: doctor.id, date: dateOnly(date), status: { not: 'CANCELLED' } },
    select: { timeSlot: true },
  });
  const takenSet = new Set(taken.map((a) => a.timeSlot));
  res.json(slotsFor(doctor).map((time) => ({ time, available: !takenSet.has(time) && !isPastSlot(date, time) })));
});

export function assertSlot(doctor: { availableDays: number[]; startTime: string; endTime: string; slotMinutes: number }, date: string, time: string) {
  if (!doctor.availableDays.includes(dateOnly(date).getUTCDay())) throw badRequest('DOCTOR_UNAVAILABLE', 'The doctor does not see patients on this day');
  if (!slotsFor(doctor).includes(time)) throw badRequest('INVALID_SLOT', 'This time is not one of the doctor\'s slots');
  if (isPastSlot(date, time)) throw badRequest('PAST_SLOT', 'This time has already passed today');
}
