import { Prisma, PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

// Send money as plain JSON numbers (e.g. 1500.5) instead of Decimal strings.
// Values are stored as NUMERIC(12,2) and all arithmetic is done in paise.
(Prisma.Decimal.prototype as unknown as { toJSON: () => number }).toJSON = function (this: Prisma.Decimal) {
  return this.toNumber();
};

export type Tx = Prisma.TransactionClient;
