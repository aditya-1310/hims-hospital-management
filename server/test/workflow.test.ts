// The brief's section 3 scenario, step by step, through the HTTP API.
import { beforeAll, describe, expect, it } from 'vitest';
import { futureDate, loginAs, resetDb, samplePatient, seedFixture } from './helpers.js';

describe('end-to-end HIMS workflow (brief section 3)', () => {
  let fx: Awaited<ReturnType<typeof seedFixture>>;
  let reception: Awaited<ReturnType<typeof loginAs>>;
  let doctor: Awaited<ReturnType<typeof loginAs>>;
  let billing: Awaited<ReturnType<typeof loginAs>>;
  let patientId: number;
  let appointmentId: number;
  let admissionId: number;
  let billId: number;

  beforeAll(async () => {
    await resetDb();
    fx = await seedFixture();
    reception = await loginAs('RECEPTION');
    doctor = await loginAs('DOCTOR');
    billing = await loginAs('BILLING');
  });

  it('1. registers a patient with a unique generated UHID', async () => {
    const a = await reception.post('/api/patients').send(samplePatient);
    expect(a.status).toBe(201);
    expect(a.body.uhid).toMatch(/^UHID-\d{6}$/);
    const b = await reception.post('/api/patients').send({ ...samplePatient, fullName: 'Second Demo' });
    expect(b.status).toBe(201);
    expect(b.body.uhid).not.toBe(a.body.uhid);
    patientId = a.body.id;

    const search = await reception.get('/api/patients').query({ q: a.body.uhid });
    expect(search.body.data.map((p: { id: number }) => p.id)).toEqual([patientId]);
  });

  it('2. books an appointment that shows in the appointment list', async () => {
    const date = futureDate();
    const res = await reception.post('/api/appointments').send({
      patientId, doctorId: fx.doctor.id, date, timeSlot: '10:00', reason: 'Fever for 3 days',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('BOOKED');
    appointmentId = res.body.id;

    const list = await reception.get('/api/appointments').query({ date });
    expect(list.body.data.some((a: { id: number }) => a.id === appointmentId)).toBe(true);
  });

  it('3. doctor sees the appointment, records a consultation and the visit is completed', async () => {
    const mine = await doctor.get('/api/appointments').query({ mine: 'true' });
    expect(mine.body.data.map((a: { id: number }) => a.id)).toContain(appointmentId);

    expect((await reception.patch(`/api/appointments/${appointmentId}/status`).send({ status: 'CHECKED_IN' })).status).toBe(200);

    const res = await doctor.post(`/api/appointments/${appointmentId}/consultation`).send({
      symptoms: 'High fever, body ache',
      diagnosis: 'Suspected viral fever',
      notes: 'Admit for observation',
      advice: 'Hydration, rest',
      prescription: [{ medicine: 'Paracetamol 650mg', dosage: '1 tab', frequency: 'TDS', duration: '3 days' }],
    });
    expect(res.status).toBe(201);
    const appt = await doctor.get(`/api/appointments/${appointmentId}`);
    expect(appt.body.status).toBe('COMPLETED');
    expect(appt.body.consultation.diagnosis).toBe('Suspected viral fever');
  });

  it('4. admits the patient into an available bed', async () => {
    const res = await reception.post('/api/admissions').send({
      patientId, doctorId: fx.doctor.id, reason: 'Viral fever observation', bedId: fx.bed1.id,
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('ADMITTED');
    admissionId = res.body.id;
    billId = res.body.bill.id;
    expect(billId).toBeTruthy();
  });

  it('5. the bed becomes Occupied and cannot be given to another patient', async () => {
    const beds = await reception.get('/api/beds');
    const bed = beds.body.find((b: { id: number }) => b.id === fx.bed1.id);
    expect(bed.status).toBe('OCCUPIED');

    const other = await reception.post('/api/patients').send({ ...samplePatient, fullName: 'Other Demo' });
    const clash = await reception.post('/api/admissions').send({
      patientId: other.body.id, doctorId: fx.doctor.id, reason: 'Test', bedId: fx.bed1.id,
    });
    expect(clash.status).toBe(409);
  });

  it('6. bill takes room and lab charges; totals and balance are right', async () => {
    const room = await billing.post(`/api/bills/${billId}/room-charges`).send({ days: 2 });
    expect(room.status).toBe(201);
    const lab = await billing.post(`/api/bills/${billId}/items`).send({ rateCode: 'CBC', quantity: 1 });
    expect(lab.status).toBe(201);
    const bill = await billing.get(`/api/bills/${billId}`);
    // 2 x 1500 room + 350 lab = 3350
    expect(bill.body.subtotal).toBe(3350);
    expect(bill.body.total).toBe(3350);
    expect(bill.body.balance).toBe(3350);
    expect(bill.body.paymentStatus).toBe('UNPAID');
  });

  it('7. discharge is blocked while dues are pending, then succeeds once paid', async () => {
    const dischargeBody = { finalDiagnosis: 'Viral fever, resolved', summary: 'Recovered with supportive care', advice: 'Rest' };
    const blocked = await doctor.post(`/api/admissions/${admissionId}/discharge`).send(dischargeBody);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('OUTSTANDING_BALANCE');

    const part = await billing.post(`/api/bills/${billId}/payments`).send({ amount: 1000, mode: 'CASH' });
    expect(part.status).toBe(201);
    expect(part.body.paymentStatus).toBe('PARTIALLY_PAID');
    expect(part.body.balance).toBe(2350);

    const rest = await billing.post(`/api/bills/${billId}/payments`).send({ amount: 2350, mode: 'UPI', reference: 'UPI-DEMO-1' });
    expect(rest.body.paymentStatus).toBe('PAID');
    expect(rest.body.balance).toBe(0);

    const done = await doctor.post(`/api/admissions/${admissionId}/discharge`).send(dischargeBody);
    expect(done.status).toBe(200);
  });

  it('8. patient is Discharged, the bed is Available, and history shows it all', async () => {
    const adm = await reception.get(`/api/admissions/${admissionId}`);
    expect(adm.body.status).toBe('DISCHARGED');
    expect(adm.body.discharge.finalDiagnosis).toBe('Viral fever, resolved');

    const beds = await reception.get('/api/beds');
    expect(beds.body.find((b: { id: number }) => b.id === fx.bed1.id).status).toBe('AVAILABLE');

    const profile = await reception.get(`/api/patients/${patientId}`);
    expect(profile.body.appointments).toHaveLength(1);
    expect(profile.body.admissions).toHaveLength(1);
    expect(profile.body.admissions[0].discharge).toBeTruthy();
    expect(profile.body.bills).toHaveLength(1);
  });
});
