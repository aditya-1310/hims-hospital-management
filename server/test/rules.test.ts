// Business rules and integrity guards from brief sections 2 and 7.
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, futureDate, loginAs, resetDb, samplePatient, seedFixture } from './helpers.js';
import { prisma } from '../src/db.js';

let fx: Awaited<ReturnType<typeof seedFixture>>;

beforeEach(async () => {
  await resetDb();
  fx = await seedFixture();
});

async function newPatient(agent: Awaited<ReturnType<typeof loginAs>>, name = 'Rule Demo') {
  return (await agent.post('/api/patients').send({ ...samplePatient, fullName: name })).body;
}

describe('authentication and roles', () => {
  it('rejects a wrong password with 401 and never returns the password hash', async () => {
    const bad = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', password: 'nope' });
    expect(bad.status).toBe(401);
    const admin = await loginAs('ADMIN');
    const me = await admin.get('/api/auth/me');
    expect(me.body.user.role).toBe('ADMIN');
    expect(JSON.stringify(me.body)).not.toContain('passwordHash');
    const users = await admin.get('/api/users');
    expect(JSON.stringify(users.body)).not.toContain('passwordHash');
  });

  it('stores passwords hashed', async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.local' } });
    expect(u.passwordHash).not.toContain('Passw0rd');
    expect(u.passwordHash).toMatch(/^\$2[aby]\$/);
  });

  it('protects private APIs with 401 when not logged in', async () => {
    for (const path of ['/api/patients', '/api/appointments', '/api/beds', '/api/bills', '/api/dashboard']) {
      expect((await request(app).get(path)).status).toBe(401);
    }
  });

  it('logout ends the session', async () => {
    const agent = await loginAs('RECEPTION');
    expect((await agent.post('/api/auth/logout')).status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('inactive users cannot log in', async () => {
    await prisma.user.update({ where: { email: 'nurse@test.local' }, data: { active: false } });
    const res = await request(app).post('/api/auth/login').send({ email: 'nurse@test.local', password: 'Passw0rd!' });
    expect(res.status).toBe(401);
  });

  it('enforces roles on the backend, not just in the UI', async () => {
    const reception = await loginAs('RECEPTION');
    const billing = await loginAs('BILLING');
    const nurse = await loginAs('NURSE');
    // Reception cannot manage users, doctors or rates
    expect((await reception.post('/api/users').send({ name: 'x', email: 'x@test.local', password: 'Passw0rd!', role: 'ADMIN' })).status).toBe(403);
    expect((await reception.post('/api/doctors').send({})).status).toBe(403);
    // Billing cannot register patients
    expect((await billing.post('/api/patients').send(samplePatient)).status).toBe(403);
    // Nurse cannot record payments
    const p = await newPatient(reception);
    const adm = await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id });
    expect((await nurse.post(`/api/bills/${adm.body.bill.id}/payments`).send({ amount: 10, mode: 'CASH' })).status).toBe(403);
  });

  it('admin can create users who can then log in', async () => {
    const admin = await loginAs('ADMIN');
    const res = await admin.post('/api/users').send({ name: 'New Desk', email: 'desk@test.local', password: 'Desk12345!', role: 'RECEPTION' });
    expect(res.status).toBe(201);
    const login = await request(app).post('/api/auth/login').send({ email: 'desk@test.local', password: 'Desk12345!' });
    expect(login.status).toBe(200);
  });
});

describe('validation and error handling', () => {
  it('rejects invalid patient input with 400 and field details', async () => {
    const reception = await loginAs('RECEPTION');
    const res = await reception.post('/api/patients').send({ fullName: '', gender: 'X', phone: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toBeTruthy();
  });

  it('requires age or date of birth', async () => {
    const reception = await loginAs('RECEPTION');
    const { dateOfBirth: _omit, ...noDob } = samplePatient;
    expect((await reception.post('/api/patients').send(noDob)).status).toBe(400);
    expect((await reception.post('/api/patients').send({ ...noDob, age: 40 })).status).toBe(201);
  });

  it('returns 404 for unknown records and never leaks stack traces', async () => {
    const reception = await loginAs('RECEPTION');
    const res = await reception.get('/api/patients/999999');
    expect(res.status).toBe(404);
    const bad = await reception.get('/api/patients/not-a-number');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).not.toMatch(/at .*\.(ts|js):\d+/);
  });

  it('updates patient records', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    const res = await reception.patch(`/api/patients/${p.id}`).send({ phone: '9000000009' });
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe('9000000009');
    expect(res.body.uhid).toBe(p.uhid);
  });
});

describe('appointments', () => {
  it('blocks a second booking for the same doctor and slot, allows it after cancellation', async () => {
    const reception = await loginAs('RECEPTION');
    const a = await newPatient(reception, 'A');
    const b = await newPatient(reception, 'B');
    const date = futureDate();
    const first = await reception.post('/api/appointments').send({ patientId: a.id, doctorId: fx.doctor.id, date, timeSlot: '09:30' });
    expect(first.status).toBe(201);
    const dup = await reception.post('/api/appointments').send({ patientId: b.id, doctorId: fx.doctor.id, date, timeSlot: '09:30' });
    expect(dup.status).toBe(409);
    // Same slot with another doctor is fine
    expect((await reception.post('/api/appointments').send({ patientId: b.id, doctorId: fx.otherDoctor.id, date, timeSlot: '09:30' })).status).toBe(201);
    // Cancel frees the slot
    expect((await reception.patch(`/api/appointments/${first.body.id}/status`).send({ status: 'CANCELLED' })).status).toBe(200);
    expect((await reception.post('/api/appointments').send({ patientId: b.id, doctorId: fx.doctor.id, date, timeSlot: '09:30' })).status).toBe(201);
  });

  it('rejects slots outside the doctor availability and dates in the past', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    expect((await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date: futureDate(), timeSlot: '15:00' })).status).toBe(400);
    expect((await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date: futureDate(), timeSlot: '09:07' })).status).toBe(400);
    expect((await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date: '2020-01-01', timeSlot: '09:00' })).status).toBe(400);
  });

  it('lists free and taken slots for a doctor', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    const date = futureDate();
    await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date, timeSlot: '09:15' });
    const res = await reception.get(`/api/doctors/${fx.doctor.id}/slots`).query({ date });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(16); // 09:00-13:00 every 15 min
    expect(res.body.find((s: { time: string }) => s.time === '09:15').available).toBe(false);
    expect(res.body.find((s: { time: string }) => s.time === '09:00').available).toBe(true);
  });

  it('allows only sensible status changes', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    const appt = await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date: futureDate(), timeSlot: '11:00' });
    const id = appt.body.id;
    expect((await reception.patch(`/api/appointments/${id}/status`).send({ status: 'CONFIRMED' })).status).toBe(200);
    expect((await reception.patch(`/api/appointments/${id}/status`).send({ status: 'CANCELLED' })).status).toBe(200);
    expect((await reception.patch(`/api/appointments/${id}/status`).send({ status: 'CHECKED_IN' })).status).toBe(409);
  });

  it('a doctor cannot record a consultation for another doctor\'s appointment', async () => {
    const reception = await loginAs('RECEPTION');
    const doctor = await loginAs('DOCTOR');
    const p = await newPatient(reception);
    const appt = await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.otherDoctor.id, date: futureDate(), timeSlot: '11:00' });
    const res = await doctor.post(`/api/appointments/${appt.body.id}/consultation`).send({ diagnosis: 'x' });
    expect(res.status).toBe(403);
  });

  it('cannot consult on a cancelled appointment or twice on one', async () => {
    const reception = await loginAs('RECEPTION');
    const doctor = await loginAs('DOCTOR');
    const p = await newPatient(reception);
    const date = futureDate();
    const a1 = await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date, timeSlot: '10:00' });
    await reception.patch(`/api/appointments/${a1.body.id}/status`).send({ status: 'CANCELLED' });
    expect((await doctor.post(`/api/appointments/${a1.body.id}/consultation`).send({ diagnosis: 'x' })).status).toBe(409);
    const a2 = await reception.post('/api/appointments').send({ patientId: p.id, doctorId: fx.doctor.id, date, timeSlot: '10:15' });
    expect((await doctor.post(`/api/appointments/${a2.body.id}/consultation`).send({ diagnosis: 'x' })).status).toBe(201);
    expect((await doctor.post(`/api/appointments/${a2.body.id}/consultation`).send({ diagnosis: 'y' })).status).toBe(409);
  });
});

describe('admissions and beds', () => {
  it('a patient cannot have two active admissions', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    expect((await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id })).status).toBe(201);
    expect((await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed2.id })).status).toBe(409);
  });

  it('allocates a bed later and moves the patient, freeing the old bed', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    const adm = await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x' });
    expect(adm.status).toBe(201);
    expect(adm.body.bedId).toBeNull();
    expect((await reception.post(`/api/admissions/${adm.body.id}/bed`).send({ bedId: fx.bed1.id })).status).toBe(200);
    expect((await reception.post(`/api/admissions/${adm.body.id}/bed`).send({ bedId: fx.bed2.id })).status).toBe(200);
    const beds = (await reception.get('/api/beds')).body;
    expect(beds.find((b: { id: number }) => b.id === fx.bed1.id).status).toBe('AVAILABLE');
    expect(beds.find((b: { id: number }) => b.id === fx.bed2.id).status).toBe('OCCUPIED');
  });

  it('cannot allocate a bed under cleaning or maintenance, and cannot hand-edit an occupied bed', async () => {
    const reception = await loginAs('RECEPTION');
    const nurse = await loginAs('NURSE');
    expect((await nurse.patch(`/api/beds/${fx.bed2.id}/status`).send({ status: 'MAINTENANCE' })).status).toBe(200);
    const p = await newPatient(reception);
    expect((await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed2.id })).status).toBe(409);
    await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id });
    expect((await nurse.patch(`/api/beds/${fx.bed1.id}/status`).send({ status: 'AVAILABLE' })).status).toBe(409);
    expect((await nurse.patch(`/api/beds/${fx.bed2.id}/status`).send({ status: 'OCCUPIED' })).status).toBe(400);
  });

  it('two simultaneous admissions into one bed: exactly one wins', async () => {
    const reception = await loginAs('RECEPTION');
    const a = await newPatient(reception, 'Race A');
    const b = await newPatient(reception, 'Race B');
    const [r1, r2] = await Promise.all([
      reception.post('/api/admissions').send({ patientId: a.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id }),
      reception.post('/api/admissions').send({ patientId: b.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    expect(await prisma.admission.count({ where: { bedId: fx.bed1.id, status: 'ADMITTED' } })).toBe(1);
  });
});

describe('billing', () => {
  async function admittedBill() {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    const adm = await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id });
    return { admissionId: adm.body.id as number, billId: adm.body.bill.id as number };
  }

  it('applies discount then tax and rejects overpayment', async () => {
    const billing = await loginAs('BILLING');
    const { billId } = await admittedBill();
    await billing.post(`/api/bills/${billId}/items`).send({ category: 'PROCEDURE', description: 'Dressing', quantity: 2, unitPrice: 499.99 });
    const res = await billing.patch(`/api/bills/${billId}`).send({ discountPercent: 10, taxPercent: 5 });
    expect(res.status).toBe(200);
    // subtotal 999.98, discount 100.00, taxable 899.98, tax 45.00, total 944.98
    expect(res.body.subtotal).toBe(999.98);
    expect(res.body.discount).toBe(100);
    expect(res.body.tax).toBe(45);
    expect(res.body.total).toBe(944.98);
    expect((await billing.post(`/api/bills/${billId}/payments`).send({ amount: 1000, mode: 'CARD' })).status).toBe(400);
    expect((await billing.post(`/api/bills/${billId}/payments`).send({ amount: 0, mode: 'CARD' })).status).toBe(400);
  });

  it('removing an item recalculates the bill', async () => {
    const billing = await loginAs('BILLING');
    const { billId } = await admittedBill();
    const item = await billing.post(`/api/bills/${billId}/items`).send({ rateCode: 'CBC', quantity: 2 });
    expect(item.body.subtotal).toBe(700);
    const itemId = item.body.items[0].id;
    const res = await billing.delete(`/api/bills/${billId}/items/${itemId}`);
    expect(res.status).toBe(200);
    expect(res.body.subtotal).toBe(0);
  });

  it('cannot remove items below what is already paid', async () => {
    const billing = await loginAs('BILLING');
    const { billId } = await admittedBill();
    const item = await billing.post(`/api/bills/${billId}/items`).send({ rateCode: 'CBC', quantity: 1 });
    await billing.post(`/api/bills/${billId}/payments`).send({ amount: 350, mode: 'CASH' });
    expect((await billing.delete(`/api/bills/${billId}/items/${item.body.items[0].id}`)).status).toBe(409);
  });

  it('room charges use the ward daily rate', async () => {
    const billing = await loginAs('BILLING');
    const { billId } = await admittedBill();
    const res = await billing.post(`/api/bills/${billId}/room-charges`).send({ days: 3 });
    expect(res.status).toBe(201);
    const roomLine = res.body.items.find((i: { category: string }) => i.category === 'ROOM');
    expect(roomLine.quantity).toBe(3);
    expect(roomLine.unitPrice).toBe(1500);
    expect(res.body.subtotal).toBe(4500);
  });
});

describe('discharge', () => {
  async function admittedWithDues() {
    const reception = await loginAs('RECEPTION');
    const billing = await loginAs('BILLING');
    const p = await newPatient(reception);
    const adm = await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id });
    await billing.post(`/api/bills/${adm.body.bill.id}/items`).send({ rateCode: 'CBC', quantity: 1 });
    return adm.body.id as number;
  }
  const body = { finalDiagnosis: 'Recovered', summary: 'Stable at discharge' };

  it('only an Admin may override dues, the override needs a reason, and it is audited', async () => {
    const admissionId = await admittedWithDues();
    const reception = await loginAs('RECEPTION');
    const admin = await loginAs('ADMIN');

    expect((await reception.post(`/api/admissions/${admissionId}/discharge`).send({ ...body, override: { reason: 'Insurance pending' } })).status).toBe(403);
    expect((await admin.post(`/api/admissions/${admissionId}/discharge`).send({ ...body, override: { reason: '' } })).status).toBe(400);

    const ok = await admin.post(`/api/admissions/${admissionId}/discharge`).send({ ...body, override: { reason: 'Insurance claim pending' } });
    expect(ok.status).toBe(200);
    expect(ok.body.discharge.overrideUsed).toBe(true);
    expect(ok.body.discharge.balanceAtDischarge).toBe(350);

    const logs = await admin.get('/api/audit-logs');
    const entry = logs.body.find((l: { action: string }) => l.action === 'DISCHARGE_OVERRIDE');
    expect(entry).toBeTruthy();
    expect(entry.entityId).toBe(admissionId);
    expect(entry.details.reason).toBe('Insurance claim pending');
    expect((await reception.get('/api/audit-logs')).status).toBe(403);
  });

  it('cannot discharge twice, and bill items are locked after discharge', async () => {
    const admissionId = await admittedWithDues();
    const admin = await loginAs('ADMIN');
    const res = await admin.post(`/api/admissions/${admissionId}/discharge`).send({ ...body, override: { reason: 'Charity case' } });
    expect((await admin.post(`/api/admissions/${admissionId}/discharge`).send(body)).status).toBe(409);
    const billId = res.body.bill.id;
    expect((await admin.post(`/api/bills/${billId}/items`).send({ rateCode: 'CBC', quantity: 1 })).status).toBe(409);
    // Dues can still be collected after an override discharge
    expect((await admin.post(`/api/bills/${billId}/payments`).send({ amount: 350, mode: 'CASH' })).status).toBe(201);
  });
});

describe('dashboard and reports', () => {
  it('summarises patients, appointments, beds, admissions and dues', async () => {
    const reception = await loginAs('RECEPTION');
    const billing = await loginAs('BILLING');
    const p = await newPatient(reception);
    const adm = await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id });
    await billing.post(`/api/bills/${adm.body.bill.id}/items`).send({ rateCode: 'CBC', quantity: 1 });
    const res = await reception.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.totalPatients).toBe(1);
    expect(res.body.activeAdmissions).toBe(1);
    expect(res.body.beds.OCCUPIED).toBe(1);
    expect(res.body.beds.AVAILABLE).toBe(1);
    expect(res.body.pendingDues).toBe(350);
    expect(typeof res.body.todaysAppointments).toBe('number');
  });

  it('filters bills by payment status', async () => {
    const reception = await loginAs('RECEPTION');
    const p = await newPatient(reception);
    await reception.post('/api/admissions').send({ patientId: p.id, doctorId: fx.doctor.id, reason: 'x', bedId: fx.bed1.id });
    const unpaid = await reception.get('/api/bills').query({ status: 'UNPAID' });
    expect(unpaid.body.data).toHaveLength(1);
    const paid = await reception.get('/api/bills').query({ status: 'PAID' });
    expect(paid.body.data).toHaveLength(0);
  });
});
