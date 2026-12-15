import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { requireRole } from '../auth.js';
import { badRequest, conflict, notFound, parseId } from '../errors.js';
import { MAX_LINE_AMOUNT, billInclude, lockBill, recalcBill } from '../billing.js';
import { id, money, optionalText, percent, text } from '../validation.js';

export const billsRouter = Router();
const canBill = requireRole('ADMIN', 'BILLING', 'RECEPTION');
const CATEGORIES = ['CONSULTATION', 'ROOM', 'PROCEDURE', 'LAB', 'PHARMACY', 'OTHER'] as const;

billsRouter.get('/', async (req, res) => {
  const where: Prisma.BillWhereInput = {};
  if (req.query.status) where.paymentStatus = z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID']).parse(req.query.status);
  const q = String(req.query.q ?? '').trim();
  if (q) {
    where.OR = [
      { billNo: { contains: q, mode: 'insensitive' } },
      { patient: { fullName: { contains: q, mode: 'insensitive' } } },
      { patient: { uhid: { contains: q, mode: 'insensitive' } } },
    ];
  }
  const data = await prisma.bill.findMany({
    where,
    orderBy: { id: 'desc' },
    take: 200,
    include: { patient: billInclude.patient, admission: { select: { id: true, status: true } } },
  });
  res.json({ data });
});

billsRouter.get('/:id', async (req, res) => {
  const bill = await prisma.bill.findUnique({ where: { id: parseId(req.params.id) }, include: billInclude });
  if (!bill) throw notFound('Bill');
  res.json(bill);
});

// Standalone bill (e.g. OPD visit) not tied to an admission.
billsRouter.post('/', canBill, async (req, res) => {
  const { patientId } = z.object({ patientId: id }).parse(req.body);
  if (!(await prisma.patient.findUnique({ where: { id: patientId } }))) throw notFound('Patient');
  const bill = await prisma.$transaction(async (tx) => {
    const b = await tx.bill.create({ data: { patientId, billNo: `TMP-${randomUUID()}` } });
    return tx.bill.update({ where: { id: b.id }, data: { billNo: `BILL-${String(b.id).padStart(6, '0')}` }, include: billInclude });
  });
  res.status(201).json(bill);
});

// Charges are frozen once the admission is discharged; payments are not.
function assertEditable(bill: { admission: { status: string } | null }) {
  if (bill.admission?.status === 'DISCHARGED') throw conflict('BILL_LOCKED', 'Charges cannot change after discharge');
}

async function withBill(billId: number, fn: (tx: Tx, bill: Awaited<ReturnType<typeof lockBill>>) => Promise<unknown>) {
  return prisma.$transaction(async (tx) => {
    const bill = await lockBill(tx, billId);
    await fn(tx, bill);
    return recalcBill(tx, billId);
  });
}

billsRouter.patch('/:id', canBill, async (req, res) => {
  const input = z.object({ discountPercent: percent.optional(), taxPercent: percent.optional() }).parse(req.body);
  const bill = await withBill(parseId(req.params.id), async (tx, b) => {
    assertEditable(b);
    await tx.bill.update({ where: { id: b.id }, data: input });
  });
  res.json(bill);
});

const itemSchema = z.union([
  z.object({ rateCode: text(40), quantity: z.coerce.number().int().min(1).max(1000).default(1), description: optionalText(200) }),
  z.object({ category: z.enum(CATEGORIES), description: text(200), quantity: z.coerce.number().int().min(1).max(1000), unitPrice: money }),
]);

billsRouter.post('/:id/items', canBill, async (req, res) => {
  const input = itemSchema.parse(req.body);
  const bill = await withBill(parseId(req.params.id), async (tx, b) => {
    assertEditable(b);
    let line: { category: (typeof CATEGORIES)[number]; description: string; quantity: number; unitPrice: Prisma.Decimal | number };
    if ('rateCode' in input) {
      const rate = await tx.chargeRate.findUnique({ where: { code: input.rateCode } });
      if (!rate) throw badRequest('UNKNOWN_RATE', `No charge rate with code ${input.rateCode}`);
      line = { category: rate.category, description: input.description || rate.name, quantity: input.quantity, unitPrice: rate.unitPrice };
    } else {
      line = input;
    }
    const amount = Number(line.unitPrice) * line.quantity;
    if (amount > MAX_LINE_AMOUNT) throw badRequest('LINE_TOO_LARGE', 'One charge line cannot exceed ₹1 crore');
    await tx.billItem.create({ data: { ...line, billId: b.id, amount } });
  });
  res.status(201).json(bill);
});

billsRouter.delete('/:id/items/:itemId', canBill, async (req, res) => {
  const itemId = parseId(req.params.itemId);
  const bill = await withBill(parseId(req.params.id), async (tx, b) => {
    assertEditable(b);
    const { count } = await tx.billItem.deleteMany({ where: { id: itemId, billId: b.id } });
    if (count === 0) throw notFound('Bill item');
  });
  res.json(bill);
});

// Room charges from the ward's daily rate. Days default to nights since admission (min 1).
billsRouter.post('/:id/room-charges', canBill, async (req, res) => {
  const { days } = z.object({ days: z.coerce.number().int().min(1).max(365).optional() }).parse(req.body ?? {});
  const bill = await withBill(parseId(req.params.id), async (tx, b) => {
    assertEditable(b);
    if (!b.admission?.bed) throw conflict('NO_BED', 'This bill has no admission with an allocated bed');
    const { bed } = b.admission;
    const n = days ?? Math.max(1, Math.ceil((Date.now() - b.admission.admittedAt.getTime()) / 86_400_000));
    await tx.billItem.create({
      data: {
        billId: b.id,
        category: 'ROOM',
        description: `Room charges: ${bed.ward.name}, bed ${bed.bedNumber}`,
        quantity: n,
        unitPrice: bed.ward.dailyRate,
        amount: Number(bed.ward.dailyRate) * n,
      },
    });
  });
  res.status(201).json(bill);
});

const paymentSchema = z.object({
  amount: money.refine((v) => v > 0, 'Amount must be more than zero'),
  mode: z.enum(['CASH', 'CARD', 'UPI', 'BANK_TRANSFER', 'INSURANCE']),
  reference: optionalText(100),
});

billsRouter.post('/:id/payments', canBill, async (req, res) => {
  const input = paymentSchema.parse(req.body);
  const bill = await withBill(parseId(req.params.id), async (tx, b) => {
    if (input.amount > Number(b.balance)) {
      throw badRequest('OVERPAYMENT', `Payment exceeds the outstanding balance of ₹${Number(b.balance).toFixed(2)}`);
    }
    await tx.payment.create({ data: { ...input, billId: b.id, receivedById: req.user!.id } });
  });
  res.status(201).json(bill);
});
