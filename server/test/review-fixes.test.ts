// Regressions from the independent pre-submission review.
import { beforeEach, describe, expect, it } from 'vitest';
import { futureDate, loginAs, resetDb, samplePatient, seedFixture } from './helpers.js';
import { prisma } from '../src/db.js';
import { isPastSlot } from '../src/time.js';

let fx: Awaited<ReturnType<typeof seedFixture>>;
beforeEach(async () => {
  await resetDb();
  fx = await seedFixture();
});

describe('review fixes', () => {
  it('bed moves racing a discharge never leave an occupied bed without a patient', async () => {
    const admin = await loginAs('ADMIN');
    const extraBed = await prisma.bed.create({ data: { wardId: fx.ward.id, bedNumber: 'A-103' } });
    for (let i = 0; i < 5; i++) {
      const p = (await admin.post('/api/patients').send({ ...samplePatient, fullName: `Race ${i}` })).body;
      const adm = (await admin.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id })).body;
      const results = await Promise.all([
        admin.post(`/api/admissions/${adm.id}/bed`).send({ bedId: fx.bed2.id }),
        admin.post(`/api/admissions/${adm.id}/bed`).send({ bedId: extraBed.id }),
        admin.post(`/api/admissions/${adm.id}/discharge`).send({ finalDiagnosis: 'x', summary: 'y' }),
      ]);
      for (const r of results) expect(r.status).toBeLessThan(500);
      const orphaned = await prisma.bed.findMany({
        where: { status: 'OCCUPIED', admissions: { none: { status: 'ADMITTED' } } },
      });
      expect(orphaned).toEqual([]);
      await prisma.bed.updateMany({ data: { status: 'AVAILABLE' } });
      await prisma.admission.updateMany({ data: { status: 'DISCHARGED' } });
    }
  });

  it('a bill line too large for the database is a 400, not a 500', async () => {
    const admin = await loginAs('ADMIN');
    const p = (await admin.post('/api/patients').send(samplePatient)).body;
    const adm = (await admin.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x' })).body;
    const res = await admin.post(`/api/bills/${adm.bill.id}/items`).send({ category: 'OTHER', description: 'Huge', quantity: 1000, unitPrice: 10_000_000 });
    expect(res.status).toBe(400);
  });

  it('slots earlier than now on today are past', () => {
    const now = new Date('2026-12-15T06:00:00Z'); // 11:30 IST
    expect(isPastSlot('2026-12-15', '11:15', now)).toBe(true);
    expect(isPastSlot('2026-12-15', '11:30', now)).toBe(false);
    expect(isPastSlot('2026-12-16', '09:00', now)).toBe(false);
  });

  it('editing a patient cannot remove both age and date of birth', async () => {
    const reception = await loginAs('RECEPTION');
    const p = (await reception.post('/api/patients').send(samplePatient)).body;
    expect((await reception.patch(`/api/patients/${p.id}`).send({ dateOfBirth: null, age: null })).status).toBe(400);
    expect((await reception.patch(`/api/patients/${p.id}`).send({ dateOfBirth: null, age: 41 })).status).toBe(200);
  });

  it('a doctor profile already linked to a login cannot be taken by another user', async () => {
    const admin = await loginAs('ADMIN');
    const res = await admin.post('/api/users').send({ name: 'Second', email: 'second@test.local', password: 'Passw0rd!', role: 'DOCTOR', doctorId: fx.doctor.id });
    expect(res.status).toBe(409);
    expect((await prisma.doctor.findUniqueOrThrow({ where: { id: fx.doctor.id } })).userId).toBe(fx.users.DOCTOR.id);
  });

  it('a reference to a missing record is a 4xx, not a 500', async () => {
    const admin = await loginAs('ADMIN');
    const res = await admin.post('/api/doctors').send({
      name: 'Dr. Ghost', departmentId: 99999, speciality: 'x', availableDays: [1], startTime: '09:00', endTime: '10:00', slotMinutes: 15, consultationFee: 100,
    });
    expect([400, 404]).toContain(res.status);
  });

  it('a past slot today is shown as unavailable', async () => {
    // Uses a doctor whose hours end at 00:15 so every slot today is already past.
    const reception = await loginAs('RECEPTION');
    const early = await prisma.doctor.create({
      data: { name: 'Dr. Early', departmentId: fx.dept.id, speciality: 'x', availableDays: [0, 1, 2, 3, 4, 5, 6], startTime: '00:00', endTime: '00:15', slotMinutes: 15, consultationFee: 1 },
    });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const slots = (await reception.get(`/api/doctors/${early.id}/slots`).query({ date: today })).body;
    expect(slots).toEqual([{ time: '00:00', available: false }]);
    void futureDate;
  });
});
