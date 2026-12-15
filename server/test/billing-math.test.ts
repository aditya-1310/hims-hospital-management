import { describe, expect, it } from 'vitest';
import { computeTotals } from '../src/billing.js';

describe('computeTotals (pure money math in paise)', () => {
  it('sums items, applies discount before tax, rounds half up to paise', () => {
    const t = computeTotals({ items: [{ quantity: 3, unitPrice: '0.10' }], discountPercent: '0', taxPercent: '0', paid: '0' });
    expect(t.subtotal).toBe(0.3); // no float drift: 3 x 0.10
    const u = computeTotals({ items: [{ quantity: 1, unitPrice: '100.00' }], discountPercent: '12.5', taxPercent: '18', paid: '0' });
    expect(u).toMatchObject({ subtotal: 100, discount: 12.5, tax: 15.75, total: 103.25, balance: 103.25, paymentStatus: 'UNPAID' });
  });

  it('derives payment status from paid vs total', () => {
    const items = [{ quantity: 1, unitPrice: '200' }];
    expect(computeTotals({ items, discountPercent: 0, taxPercent: 0, paid: '50' }).paymentStatus).toBe('PARTIALLY_PAID');
    expect(computeTotals({ items, discountPercent: 0, taxPercent: 0, paid: '200' })).toMatchObject({ paymentStatus: 'PAID', balance: 0 });
    expect(computeTotals({ items: [], discountPercent: 0, taxPercent: 0, paid: 0 })).toMatchObject({ paymentStatus: 'UNPAID', balance: 0 });
  });
});
