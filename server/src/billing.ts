import type { PaymentStatus } from '@prisma/client';
import type { Tx } from './db.js';
import { HttpError, conflict, notFound } from './errors.js';

type Money = string | number | { toString(): string };

// Limits well inside NUMERIC(12,2) so the database never overflows.
export const MAX_LINE_AMOUNT = 10_000_000; // ₹1 crore per charge line
export const MAX_BILL_TOTAL = 100_000_000; // ₹10 crore per bill

// All arithmetic in integer paise so 3 x 0.10 is exactly 0.30.
const toPaise = (v: Money) => Math.round(Number(v.toString()) * 100);
const toRupees = (p: number) => p / 100;
const pct = (paise: number, percent: Money) => Math.round((paise * Number(percent.toString())) / 100);

export function computeTotals(input: {
  items: { quantity: number; unitPrice: Money }[];
  discountPercent: Money;
  taxPercent: Money;
  paid: Money;
}) {
  const subtotal = input.items.reduce((sum, i) => sum + i.quantity * toPaise(i.unitPrice), 0);
  const discount = pct(subtotal, input.discountPercent);
  const tax = pct(subtotal - discount, input.taxPercent);
  const total = subtotal - discount + tax;
  const paid = toPaise(input.paid);
  const balance = total - paid;
  let paymentStatus: PaymentStatus = 'UNPAID';
  if (paid > 0) paymentStatus = balance <= 0 ? 'PAID' : 'PARTIALLY_PAID';
  return {
    subtotal: toRupees(subtotal),
    discount: toRupees(discount),
    tax: toRupees(tax),
    total: toRupees(total),
    paid: toRupees(paid),
    balance: toRupees(balance),
    paymentStatus,
  };
}

export const billInclude = {
  items: { orderBy: { id: 'asc' } },
  payments: { orderBy: { id: 'asc' } },
  patient: { select: { id: true, uhid: true, fullName: true } },
  admission: { select: { id: true, status: true, admittedAt: true, bed: { include: { ward: true } } } },
} as const;

// Lock the bill row for the rest of the transaction so concurrent payments
// or item edits cannot interleave and overpay or miscount.
export async function lockBill(tx: Tx, billId: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "Bill" WHERE id = ${billId} FOR UPDATE`;
  if (rows.length === 0) throw notFound('Bill');
  return tx.bill.findUniqueOrThrow({ where: { id: billId }, include: billInclude });
}

// Recompute and store totals from items and payments; refuse any change that
// would leave the bill owing less than has already been paid.
export async function recalcBill(tx: Tx, billId: number) {
  const bill = await tx.bill.findUniqueOrThrow({ where: { id: billId }, include: { items: true, payments: true } });
  const paid = bill.payments.reduce((s, p) => s + toPaise(p.amount), 0) / 100;
  const totals = computeTotals({ items: bill.items, discountPercent: bill.discountPercent, taxPercent: bill.taxPercent, paid });
  if (totals.subtotal > MAX_BILL_TOTAL) {
    throw new HttpError(400, 'BILL_TOO_LARGE', 'The bill total exceeds the ₹10 crore limit');
  }
  if (totals.balance < 0) {
    throw conflict('BELOW_PAID_AMOUNT', 'The bill total cannot drop below the amount already paid');
  }
  return tx.bill.update({ where: { id: billId }, data: totals, include: billInclude });
}
