import { Router } from 'express';
import { z } from 'zod';
import { Prisma, type AppointmentStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { HttpError, badRequest, conflict, notFound, parseId } from '../errors.js';
import { dateOnly, todayIST } from '../time.js';
import { assertSlot } from './doctors.js';
import { hhmm, id, optionalText, text, ymd } from '../validation.js';

export const appointmentsRouter = Router();

const include = {
  patient: { select: { id: true, uhid: true, fullName: true, phone: true } },
  doctor: { include: { department: true } },
  consultation: true,
} as const;

// Allowed manual status changes. COMPLETED is reached only by saving a consultation.
const NEXT: Record<AppointmentStatus, AppointmentStatus[]> = {
  BOOKED: ['CONFIRMED', 'CHECKED_IN', 'CANCELLED'],
  CONFIRMED: ['CHECKED_IN', 'CANCELLED'],
  CHECKED_IN: ['CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};
const STATUSES = ['BOOKED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'] as const;

appointmentsRouter.get('/', async (req, res) => {
  const where: Prisma.AppointmentWhereInput = {};
  if (req.query.date) where.date = dateOnly(ymd.parse(req.query.date));
  if (req.query.status) where.status = z.enum(STATUSES).parse(req.query.status);
  if (req.query.doctorId) where.doctorId = id.parse(req.query.doctorId);
  if (req.query.mine === 'true') where.doctorId = req.user!.doctorId ?? -1;
  const q = String(req.query.q ?? '').trim();
  if (q) where.patient = { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { uhid: { contains: q, mode: 'insensitive' } }] };
  const data = await prisma.appointment.findMany({ where, include, orderBy: [{ date: 'asc' }, { timeSlot: 'asc' }], take: 200 });
  res.json({ data });
});

appointmentsRouter.get('/:id', async (req, res) => {
  const appt = await prisma.appointment.findUnique({ where: { id: parseId(req.params.id) }, include });
  if (!appt) throw notFound('Appointment');
  res.json(appt);
});

const createSchema = z.object({ patientId: id, doctorId: id, date: ymd, timeSlot: hhmm, reason: optionalText(500) });

appointmentsRouter.post('/', requireRole('ADMIN', 'RECEPTION'), async (req, res) => {
  const input = createSchema.parse(req.body);
  if (input.date < todayIST()) throw badRequest('PAST_DATE', 'Appointments cannot be booked in the past');
  const [patient, doctor] = await Promise.all([
    prisma.patient.findUnique({ where: { id: input.patientId } }),
    prisma.doctor.findUnique({ where: { id: input.doctorId } }),
  ]);
  if (!patient) throw notFound('Patient');
  if (!doctor || !doctor.active) throw notFound('Doctor');
  assertSlot(doctor, input.date, input.timeSlot);
  try {
    const appt = await prisma.appointment.create({ data: { ...input, date: dateOnly(input.date) }, include });
    res.status(201).json(appt);
  } catch (e) {
    // Backed by a partial unique index, so this holds even under concurrent bookings.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw conflict('SLOT_TAKEN', `${doctor.name} is already booked at ${input.timeSlot} on ${input.date}`);
    }
    throw e;
  }
});

appointmentsRouter.patch('/:id/status', requireRole('ADMIN', 'RECEPTION', 'DOCTOR'), async (req, res) => {
  const apptId = parseId(req.params.id);
  const { status } = z.object({ status: z.enum(STATUSES) }).parse(req.body);
  const appt = await prisma.appointment.findUnique({ where: { id: apptId } });
  if (!appt) throw notFound('Appointment');
  if (req.user!.role === 'DOCTOR' && appt.doctorId !== req.user!.doctorId) throw new HttpError(403, 'FORBIDDEN', 'Not your appointment');
  if (!NEXT[appt.status].includes(status)) throw conflict('INVALID_TRANSITION', `Cannot move from ${appt.status} to ${status}`);
  // Conditional update: fails if someone else changed the status meanwhile.
  const { count } = await prisma.appointment.updateMany({ where: { id: apptId, status: appt.status }, data: { status } });
  if (count === 0) throw conflict('STALE', 'The appointment was changed by someone else; reload and try again');
  res.json(await prisma.appointment.findUnique({ where: { id: apptId }, include }));
});

const consultationSchema = z.object({
  symptoms: optionalText(),
  diagnosis: text(1000),
  notes: optionalText(),
  advice: optionalText(),
  prescription: z
    .array(z.object({ medicine: text(120), dosage: text(60), frequency: text(60), duration: text(60) }))
    .max(30)
    .default([]),
});

appointmentsRouter.post('/:id/consultation', requireRole('ADMIN', 'DOCTOR'), async (req, res) => {
  const apptId = parseId(req.params.id);
  const input = consultationSchema.parse(req.body);
  const appt = await prisma.appointment.findUnique({ where: { id: apptId }, include: { consultation: true } });
  if (!appt) throw notFound('Appointment');
  if (req.user!.role === 'DOCTOR' && appt.doctorId !== req.user!.doctorId) {
    throw new HttpError(403, 'FORBIDDEN', 'You can only consult on your own appointments');
  }
  if (appt.consultation || appt.status === 'COMPLETED') throw conflict('ALREADY_CONSULTED', 'This visit already has a consultation');
  if (appt.status === 'CANCELLED') throw conflict('APPOINTMENT_CANCELLED', 'This appointment was cancelled');

  const consultation = await prisma.$transaction(async (tx) => {
    const { count } = await tx.appointment.updateMany({ where: { id: apptId, status: appt.status }, data: { status: 'COMPLETED' } });
    if (count === 0) throw conflict('STALE', 'The appointment was changed by someone else; reload and try again');
    return tx.consultation.create({ data: { ...input, appointmentId: apptId, patientId: appt.patientId, doctorId: appt.doctorId } });
  });
  res.status(201).json(consultation);
});
