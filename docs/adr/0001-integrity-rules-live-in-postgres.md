# Integrity rules live in PostgreSQL, not only in application code

"One active booking per doctor slot", "one active admission per bed" and "one active admission per patient" are enforced by partial unique indexes added by hand to the first migration (Prisma's schema language cannot express a partial index), and bed allocation is a conditional `UPDATE ... WHERE status = 'AVAILABLE'`. A check-then-insert in Node would let two receptionists clicking at the same moment both succeed; the database makes the second one fail, and the API turns that into a 409. A test fires two admissions into one bed concurrently and asserts exactly one wins.

## Consequences

Anyone editing the schema must keep the hand-written SQL in `server/prisma/migrations/*_init/migration.sql`; `prisma migrate dev` will not regenerate it.
