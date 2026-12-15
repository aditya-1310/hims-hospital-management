// Demo data only: fictional staff, doctors and patients. Safe to run more
// than once: it does nothing if users already exist (pass --force to wipe).
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'Demo@1234';

function ymdIST(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

async function main() {
  const force = process.argv.includes('--force');
  if (!force && (await prisma.user.count()) > 0) {
    console.log('Seed skipped: data already present (use --force to reset demo data).');
    return;
  }
  if (force) {
    const tables: { tablename: string }[] = await prisma.$queryRaw`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const staff = [
    { name: 'Asha Admin', email: 'admin@hims.demo', role: 'ADMIN' },
    { name: 'Rohan Reception', email: 'reception@hims.demo', role: 'RECEPTION' },
    { name: 'Dr. Meera Iyer', email: 'doctor@hims.demo', role: 'DOCTOR' },
    { name: 'Neha Nurse', email: 'nurse@hims.demo', role: 'NURSE' },
    { name: 'Bala Billing', email: 'billing@hims.demo', role: 'BILLING' },
  ] as const;
  const users: Record<string, number> = {};
  for (const s of staff) users[s.role] = (await prisma.user.create({ data: { ...s, passwordHash } })).id;

  const depts: Record<string, number> = {};
  for (const name of ['General Medicine', 'Cardiology', 'Orthopaedics', 'Paediatrics']) {
    depts[name] = (await prisma.department.create({ data: { name } })).id;
  }
  const everyDay = [0, 1, 2, 3, 4, 5, 6];
  const weekdays = [1, 2, 3, 4, 5, 6];
  const meera = await prisma.doctor.create({
    data: {
      name: 'Dr. Meera Iyer', departmentId: depts['General Medicine'], speciality: 'Internal Medicine', phone: '9800000101',
      availableDays: everyDay, startTime: '09:00', endTime: '17:00', slotMinutes: 15, consultationFee: 500, userId: users.DOCTOR,
    },
  });
  const arjun = await prisma.doctor.create({
    data: {
      name: 'Dr. Arjun Rao', departmentId: depts.Cardiology, speciality: 'Interventional Cardiology', phone: '9800000102',
      availableDays: weekdays, startTime: '10:00', endTime: '14:00', slotMinutes: 20, consultationFee: 900,
    },
  });
  await prisma.doctor.create({
    data: {
      name: 'Dr. Kavya Menon', departmentId: depts.Orthopaedics, speciality: 'Joint Replacement', phone: '9800000103',
      availableDays: [1, 3, 5], startTime: '11:00', endTime: '16:00', slotMinutes: 20, consultationFee: 800,
    },
  });
  await prisma.doctor.create({
    data: {
      name: 'Dr. Sameer Khan', departmentId: depts.Paediatrics, speciality: 'Neonatology', phone: '9800000104',
      availableDays: everyDay, startTime: '09:00', endTime: '13:00', slotMinutes: 15, consultationFee: 600,
    },
  });

  const wards = [
    { name: 'General Ward A', type: 'GENERAL', dailyRate: 1500, prefix: 'GA', beds: 8 },
    { name: 'Semi-Private B', type: 'SEMI_PRIVATE', dailyRate: 3000, prefix: 'SB', beds: 4 },
    { name: 'Private Wing C', type: 'PRIVATE', dailyRate: 5500, prefix: 'PC', beds: 4 },
    { name: 'ICU', type: 'ICU', dailyRate: 12000, prefix: 'ICU', beds: 4 },
  ] as const;
  const bedIds: number[] = [];
  for (const w of wards) {
    const ward = await prisma.ward.create({ data: { name: w.name, type: w.type, dailyRate: w.dailyRate } });
    for (let i = 1; i <= w.beds; i++) {
      bedIds.push((await prisma.bed.create({ data: { wardId: ward.id, bedNumber: `${w.prefix}-${String(i).padStart(2, '0')}` } })).id);
    }
  }
  await prisma.bed.update({ where: { id: bedIds[6] }, data: { status: 'CLEANING' } });
  await prisma.bed.update({ where: { id: bedIds[7] }, data: { status: 'MAINTENANCE' } });

  await prisma.chargeRate.createMany({
    data: [
      { code: 'CONSULT-GEN', name: 'OPD consultation (general)', category: 'CONSULTATION', unitPrice: 500 },
      { code: 'CONSULT-SPL', name: 'OPD consultation (specialist)', category: 'CONSULTATION', unitPrice: 900 },
      { code: 'VISIT-IPD', name: 'Doctor ward visit', category: 'CONSULTATION', unitPrice: 700 },
      { code: 'CBC', name: 'Complete blood count', category: 'LAB', unitPrice: 350 },
      { code: 'LFT', name: 'Liver function test', category: 'LAB', unitPrice: 650 },
      { code: 'XRAY-CHEST', name: 'Chest X-ray', category: 'LAB', unitPrice: 800 },
      { code: 'ECG', name: 'ECG', category: 'PROCEDURE', unitPrice: 400 },
      { code: 'DRESSING', name: 'Wound dressing', category: 'PROCEDURE', unitPrice: 300 },
      { code: 'IV-SET', name: 'IV fluids and set', category: 'PHARMACY', unitPrice: 450 },
      { code: 'NURSING', name: 'Nursing care (per day)', category: 'OTHER', unitPrice: 600 },
    ],
  });

  const people = [
    ['Ananya Sharma', '1992-03-14', 'FEMALE', 'Pune'], ['Vikram Patil', '1978-11-02', 'MALE', 'Nashik'],
    ['Fatima Shaikh', '1988-07-21', 'FEMALE', 'Mumbai'], ['Rahul Deshmukh', '1965-01-30', 'MALE', 'Nagpur'],
    ['Priya Nair', '2001-09-09', 'FEMALE', 'Kochi'], ['Joseph Dsouza', '1955-05-17', 'MALE', 'Goa'],
    ['Lakshmi Reddy', '1970-12-25', 'FEMALE', 'Hyderabad'], ['Aarav Gupta', '2018-04-03', 'MALE', 'Indore'],
  ] as const;
  const patientIds: number[] = [];
  for (const [i, [fullName, dob, gender, city]] of people.entries()) {
    const p = await prisma.patient.create({
      data: {
        uhid: `TMP-${i}`, fullName, dateOfBirth: day(dob), gender, phone: `98765${String(43210 + i)}`,
        address: `${10 + i} Demo Residency, ${city}`, emergencyContactName: 'Family contact', emergencyContactPhone: `91234${String(56780 + i)}`,
      },
    });
    await prisma.patient.update({ where: { id: p.id }, data: { uhid: `UHID-${String(p.id).padStart(6, '0')}` } });
    patientIds.push(p.id);
  }

  // Today's OPD list for Dr. Meera, in a mix of states.
  const today = day(ymdIST());
  const todays = [
    { patientId: patientIds[0], timeSlot: '10:00', status: 'BOOKED', reason: 'Fever and cough for 3 days' },
    { patientId: patientIds[1], timeSlot: '10:15', status: 'CONFIRMED', reason: 'Follow-up: blood pressure' },
    { patientId: patientIds[2], timeSlot: '10:30', status: 'CHECKED_IN', reason: 'Headache, dizziness' },
  ] as const;
  for (const a of todays) await prisma.appointment.create({ data: { ...a, doctorId: meera.id, date: today } });
  await prisma.appointment.create({
    data: { patientId: patientIds[3], doctorId: arjun.id, date: day(ymdIST(1)), timeSlot: '10:20', status: 'BOOKED', reason: 'Chest pain on exertion' },
  });

  // One current inpatient with a running bill, so the bed board and dues are not empty.
  const adm = await prisma.admission.create({
    data: {
      patientId: patientIds[5], doctorId: meera.id, bedId: bedIds[0], reason: 'Community-acquired pneumonia',
      admittedAt: new Date(Date.now() - 2 * 86_400_000),
    },
  });
  await prisma.bed.update({ where: { id: bedIds[0] }, data: { status: 'OCCUPIED' } });
  const bill = await prisma.bill.create({
    data: {
      billNo: 'TMP-B', patientId: patientIds[5], admissionId: adm.id,
      items: {
        create: [
          { category: 'ROOM', description: 'Room charges: General Ward A, bed GA-01', quantity: 2, unitPrice: 1500, amount: 3000 },
          { category: 'LAB', description: 'Chest X-ray', quantity: 1, unitPrice: 800, amount: 800 },
        ],
      },
      payments: { create: [{ amount: 1000, mode: 'CASH', receivedById: users.BILLING }] },
      subtotal: 3800, total: 3800, paid: 1000, balance: 2800, paymentStatus: 'PARTIALLY_PAID',
    },
  });
  await prisma.bill.update({ where: { id: bill.id }, data: { billNo: `BILL-${String(bill.id).padStart(6, '0')}` } });

  console.log(`Seeded demo data. Staff logins use password: ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
