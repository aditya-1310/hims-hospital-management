# Money is NUMERIC(12,2) in the database and integer paise in arithmetic

Amounts are stored as `NUMERIC(12,2)` and every total is computed in integer paise (`server/src/billing.ts`), rounding half up only on percentages, so 3 x 0.10 is exactly 0.30 and totals never drift. The bill's subtotal, discount, tax, total, paid and balance are stored, and recomputed from items and payments inside the same locked transaction on every change, so lists and the dashboard can filter and sum dues without recomputing.

## Considered Options

- Floating-point rupees: simpler, but sums of decimals drift.
- Computing totals on read only: always consistent, but "pending dues" and status filters would need every item loaded.
