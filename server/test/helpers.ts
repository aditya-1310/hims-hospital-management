import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';

export const app = createApp();
export const PASSWORD = 'Passw0rd!';

// Wipe every table so each test file starts from a known state.
export async function resetDb() {
  const tables: { tablename: string }[] = await prisma.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

// Minimal fixture: one user per role, a department, a doctor who works every
// day 09:00-13:00 (linked to the doctor user), a ward with two beds, rates.
export async function seedFixture() {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const roles = ['ADMIN', 'RECEPTION', 'DOCTOR', 'NURSE', 'BILLING'] as const;
  const users: Record<string, { id: number; email: string }> = {};
  for (const role of roles) {
    users[role] = await prisma.user.create({
      data: { name: `${role} user`, email: `${role.toLowerCase()}@test.local`, passwordHash, role },
    });
  }
  const dept = await prisma.department.create({ data: { name: 'General Medicine' } });
  const doctor = await prisma.doctor.create({
    data: {
      name: 'Dr. Test Physician', departmentId: dept.id, speciality: 'Internal Medicine',
      availableDays: [0, 1, 2, 3, 4, 5, 6], startTime: '09:00', endTime: '13:00', slotMinutes: 15,
      consultationFee: 500, userId: users.DOCTOR.id,
    },
  });
  const otherDoctor = await prisma.doctor.create({
    data: {
      name: 'Dr. Other', departmentId: dept.id, speciality: 'Cardiology',
      availableDays: [0, 1, 2, 3, 4, 5, 6], startTime: '09:00', endTime: '13:00', slotMinutes: 15,
      consultationFee: 800,
    },
  });
  const ward = await prisma.ward.create({ data: { name: 'General Ward A', type: 'GENERAL', dailyRate: 1500 } });
  const bed1 = await prisma.bed.create({ data: { wardId: ward.id, bedNumber: 'A-101' } });
  const bed2 = await prisma.bed.create({ data: { wardId: ward.id, bedNumber: 'A-102' } });
  await prisma.chargeRate.createMany({
    data: [
      { code: 'CONSULT', name: 'Consultation', category: 'CONSULTATION', unitPrice: 500 },
      { code: 'CBC', name: 'Complete Blood Count', category: 'LAB', unitPrice: 350 },
    ],
  });
  return { users, dept, doctor, otherDoctor, ward, bed1, bed2 };
}

export async function loginAs(role: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: `${role.toLowerCase()}@test.local`, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${role}: ${res.status}`);
  return agent;
}

// A date a few days ahead, as YYYY-MM-DD, so bookings are never in the past.
export function futureDate(daysAhead = 3) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  return d.toISOString().slice(0, 10);
}

export const samplePatient = {
  fullName: 'Ravi Kumar Demo',
  dateOfBirth: '1985-06-15',
  gender: 'MALE',
  phone: '9876500001',
  address: '12 Demo Street, Pune',
  emergencyContactName: 'Sita Kumar',
  emergencyContactPhone: '9876500002',
};
