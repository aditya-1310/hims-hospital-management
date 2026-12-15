# HIMS: Hospital Information Management System (MVP)

A working MVP of the patient journey in a hospital: register a patient, book an OPD appointment, record the consultation, admit them to a bed, bill the stay, collect payment and discharge, which frees the bed. Built for the CodeShape 48-hour assignment.

- **Live app:** https://hims-o3gp.onrender.com (free Render instance: the first request after it has been idle can take about a minute while it wakes up)
- **API base:** https://hims-o3gp.onrender.com/api (health check: [/api/health](https://hims-o3gp.onrender.com/api/health)), see [docs/API.md](docs/API.md)
- **Walkthrough video (4:55):** https://drive.google.com/file/d/1D9DMcplhKtV46RB0PbBHckN6Gj9Q8B26/view

All data is fictional demo data. This is not for clinical use.

## Reviewer logins

Every account uses the password **`Demo@1234`**. The login page also has one-click buttons that fill these in.

| Role | Email | Can do |
|---|---|---|
| Admin | `admin@hims.demo` | Everything, including users, doctors, charge rates, audit log and discharge with dues pending (override) |
| Reception | `reception@hims.demo` | Register patients, book and manage appointments, admit, allocate beds, billing, discharge |
| Doctor | `doctor@hims.demo` | Own appointments and consultations, discharge (linked to Dr. Meera Iyer) |
| Nurse | `nurse@hims.demo` | Admit, allocate and move beds, set bed cleaning or maintenance |
| Billing | `billing@hims.demo` | Bill charges, discounts, tax and payments |

## The end-to-end flow (brief section 3)

1. **Patients → Register patient.** Saving generates a unique UHID such as `UHID-000009`.
2. On the profile, **Book appointment**: pick a doctor and date, and only that doctor's free slots are offered. A slot already booked shows as taken, and the API refuses a double booking even if two people try at once.
3. Log in as the **doctor**: **Appointments** shows their own list. **Open consultation** to record symptoms, diagnosis, advice and medicines, then **Save and complete visit**.
4. As admin or reception, on the patient profile choose **Admit patient**, then the attending doctor, reason and an available bed.
5. **Beds** shows that bed as Occupied with the patient's name. The admit form no longer offers it, and the API rejects it.
6. On the admission page, **Add room charges** (ward daily rate x days) and **Add to bill** any charge from the rate list. Subtotal, discount, tax, grand total and balance update.
7. **Discharge patient** while money is owed is blocked with the outstanding amount. Record a payment (part payments show *Partially paid*), then discharge. An Admin can instead tick *Discharge with dues pending*, which requires a reason and is recorded in the **Audit log**.
8. The admission shows **Discharged**, the bed is **Available**, and the patient profile shows the whole history.

This exact flow is an automated browser test (`client/e2e/workflow.spec.ts`).

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, TanStack Query, plain CSS (Public Sans, self-hosted) |
| Backend | Node.js, Express 5, TypeScript, Zod validation |
| Database | PostgreSQL 16 through Prisma 6 (schema and migrations in `server/prisma`) |
| Auth | bcrypt password hashes, JWT in an httpOnly SameSite cookie, role checks on every API route |
| Tests | Vitest + Supertest against a real Postgres (API), Playwright (browser) |
| Deploy | One Docker image serves the API and the built client; Render blueprint included |

```
server/
  prisma/schema.prisma        data model
  prisma/migrations/          SQL, including hand-written partial unique indexes
  prisma/seed.ts              demo data (runs only on an empty database)
  src/app.ts                  routes, security headers, static client
  src/auth.ts                 session cookie and role guard
  src/billing.ts              money math in paise, bill locking and recalculation
  src/routes/*.ts             one file per area
  test/                       API tests
client/
  src/pages/*.tsx             screens
  src/BillPanel.tsx           itemised bill, totals, payments
  e2e/workflow.spec.ts        the 8-step flow in a real browser
docs/API.md                   endpoint reference
docs/adr/                     why the less obvious decisions were made
GLOSSARY.md                   domain terms used in code and UI
```

## Run locally

Needs Node 20+ and PostgreSQL (Docker is easiest).

```bash
docker run -d --name hims-pg -e POSTGRES_USER=hims -e POSTGRES_PASSWORD=hims -e POSTGRES_DB=hims -p 55432:5432 postgres:16-alpine
npm install
cp .env.example server/.env          # then set DATABASE_URL and JWT_SECRET
cd server && npx prisma migrate deploy && npm run seed && cd ..
npm run build
npm run local -w server              # http://localhost:4000
```

For frontend development with hot reload, run `npm run local -w server` and `npm run dev -w client` (Vite on :5173 proxies `/api` to :4000).

`npm run seed -w server -- --force` wipes and re-seeds the demo data.

### Environment variables

| Name | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | Signs session cookies; use a long random value |
| `PORT` | no | Defaults to 4000 |
| `SEED_DEMO_PASSWORD` | no | Password for seeded demo accounts, default `Demo@1234` |

## Tests

```bash
# API: 46 tests against a real Postgres database (hims_test on the local container)
npm test -w server

# Browser: builds the client, migrates and seeds a throwaway hims_e2e database,
# starts the app on :4100 and clicks through the 8-step flow in Chrome
npm run e2e -w client
```

The API tests (46) cover each brief rule: unique UHID; no double booking (and the slot frees up after cancelling); slots outside OPD hours, past dates and already-passed slots today rejected; consultation only by the appointment's own doctor; no double bed allocation, including two concurrent requests for one bed and a bed move racing a discharge; one active admission per patient; bill math (discount before tax, rounding to paise, no overpayment); discharge blocked by dues; Admin-only audited override; bed released; charges locked after discharge; role checks on the backend; 401 without a session; validation errors with field details; no stack traces or password hashes in responses.

## Deploy

**Render (Blueprint):** push the repo, then in Render choose *New → Blueprint* and select it. `render.yaml` creates a PostgreSQL database and a Docker web service with a generated `JWT_SECRET`. On start the container runs migrations, seeds demo data if the database is empty, and serves the app on one URL.

**Any Docker host:**

```bash
docker build -t hims .
docker run -p 4000:4000 -e DATABASE_URL=... -e JWT_SECRET=... hims
```

## Design decisions

- **Integrity in the database.** Partial unique indexes guarantee one active booking per doctor slot, one active admission per bed and per patient. Bed allocation is a conditional update, so simultaneous requests cannot both win ([ADR 0001](docs/adr/0001-integrity-rules-live-in-postgres.md)).
- **Exact money.** `NUMERIC(12,2)` columns, with totals computed in integer paise and recomputed in a locked transaction on every change ([ADR 0002](docs/adr/0002-money-as-numeric-and-paise.md)).
- **One service.** The API serves the React build, so the session cookie is same-origin and there is a single URL to test ([ADR 0003](docs/adr/0003-one-service-serves-api-and-client.md)).
- **Backend-enforced roles.** The UI hides actions a role cannot take, and the API independently refuses them with 403. Reading records is open to every logged-in role (a small hospital's staff share the chart); every write is role-checked.
- **Every admission gets its bill** when it is created, so charges can be added at any point during the stay.

## Assumptions

- One bill per admission. Outpatient visits can get a standalone bill from the patient profile; consultation fees are not added automatically.
- Room charges are added by staff (days x ward rate, defaulting to nights since admission), not accrued automatically each night.
- A doctor's department comes from their profile, so an admission's department follows its attending doctor.
- "Today" means today in India Standard Time.
- On discharge a bed goes straight to Available, as the brief specifies. Staff can then mark it Cleaning.
- Moving a patient to another bed frees the old bed immediately.

## Known limitations

- No login rate limiting or password reset. The demo accounts share one published password on purpose, so reviewers can log in; set `SEED_DEMO_PASSWORD` before the first start to change it.
- No Lab role or lab orders; lab tests are billed as charges.
- Lists show the latest 200 records (patients are paginated); there is no CSV export.
- No real payment gateway (not required); payments are recorded manually.
- `npm audit` reports advisories in the Prisma CLI's own config loader (`effect`, `deepmerge-ts`), a migration-time tool that never handles user input. The suggested fix is a Prisma downgrade, so it is left as is.

## Third-party code and AI assistance

Open-source libraries are listed in the `package.json` files. Public Sans is used under the SIL Open Font License. No UI kit or template was used. This project was built with the help of an AI coding assistant (Claude); I reviewed the code and can explain the architecture and every decision above.
