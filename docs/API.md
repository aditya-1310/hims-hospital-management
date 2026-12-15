# HIMS API

Base URL: `<app-url>/api`. JSON in, JSON out. Money is in rupees as numbers with up to 2 decimals. Dates are `YYYY-MM-DD`, times `HH:MM` (24h, IST).

**Auth.** `POST /auth/login` sets an httpOnly session cookie (`hims_token`, 8 hours). Every other endpoint except `/health` needs it; with no valid session the API answers `401`. A role that may not perform an action gets `403`.

**Errors.** Always `{ "error": { "code", "message", "details"? } }`.

| Status | When | Example `code` |
|---|---|---|
| 400 | Invalid input (field list in `details`), bad id, past date, slot outside OPD hours, overpayment | `VALIDATION_ERROR`, `INVALID_SLOT`, `PAST_DATE`, `OVERPAYMENT` |
| 401 | Not logged in, wrong password, disabled account | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | Role not allowed | `FORBIDDEN` |
| 404 | Record not found | `NOT_FOUND` |
| 409 | Business rule blocks it | `SLOT_TAKEN`, `BED_UNAVAILABLE`, `ALREADY_ADMITTED`, `OUTSTANDING_BALANCE`, `BILL_LOCKED`, `INVALID_TRANSITION` |
| 500 | Unexpected; no internals are returned | `INTERNAL_ERROR` |

Roles: **A** Admin, **R** Reception, **D** Doctor, **N** Nurse, **B** Billing. "All" means any logged-in role.

## Auth

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| POST | `/auth/login` | public | `{ email, password }` | 200 `{ user }` + cookie |
| POST | `/auth/logout` | public | | 204, clears cookie |
| GET | `/auth/me` | All | | `{ user: { id, name, email, role, doctorId } }` |
| GET | `/health` | public | | `{ ok: true }` |

## Patients

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/patients` | All | `q` (name, UHID or phone), `page` | `{ data, total, page, pageSize }` |
| POST | `/patients` | A R | `{ fullName, dateOfBirth? , age?, gender: MALE\|FEMALE\|OTHER, phone, address, emergencyContactName, emergencyContactPhone }` | Needs `dateOfBirth` or `age`. 201 with generated `uhid` (`UHID-000123`) |
| GET | `/patients/:id` | All | | Profile with appointments (+consultation), admissions (+bed, discharge) and bills |
| PATCH | `/patients/:id` | A R | any create field | UHID never changes |

## Doctors and departments

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/departments` | All | | |
| POST | `/departments` | A | `{ name }` | |
| GET | `/doctors` | All | | With department |
| POST | `/doctors` | A | `{ name, departmentId, speciality, phone?, availableDays: [0-6], startTime, endTime, slotMinutes, consultationFee }` | 0 = Sunday |
| PATCH | `/doctors/:id` | A | any create field, `active` | |
| GET | `/doctors/:id/slots` | All | `date` | `[{ time, available }]`; empty on a non-OPD day |

## Appointments (OPD) and consultations

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/appointments` | All | `date`, `status`, `doctorId`, `q`, `mine=true` | `mine` = the logged-in doctor's own |
| POST | `/appointments` | A R | `{ patientId, doctorId, date, timeSlot, reason? }` | 409 `SLOT_TAKEN` if the doctor already has a non-cancelled booking in that slot; 400 if the date is past or the slot is outside OPD hours |
| GET | `/appointments/:id` | All | | With patient, doctor, consultation |
| PATCH | `/appointments/:id/status` | A R D | `{ status }` | Allowed: Booked → Confirmed / Checked-in / Cancelled; Confirmed → Checked-in / Cancelled; Checked-in → Cancelled. Doctors only for their own |
| POST | `/appointments/:id/consultation` | A D | `{ diagnosis, symptoms?, notes?, advice?, prescription: [{ medicine, dosage, frequency, duration }] }` | Marks the appointment Completed. Doctors only for their own; 409 if cancelled or already consulted |

## Wards and beds

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/wards` | All | | Wards with beds and current occupant |
| POST | `/wards` | A | `{ name, type: GENERAL\|SEMI_PRIVATE\|PRIVATE\|ICU, dailyRate }` | |
| PATCH | `/wards/:id` | A | `{ name?, dailyRate? }` | |
| POST | `/wards/:id/beds` | A | `{ bedNumber }` | |
| GET | `/beds` | All | `status`, `wardId` | Each bed with ward and current admission |
| PATCH | `/beds/:id/status` | A R N | `{ status: AVAILABLE\|CLEANING\|MAINTENANCE }` | 409 on an occupied bed; Occupied is set only by admission |

## Admissions (IPD) and discharge

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/admissions` | All | `status=ADMITTED\|DISCHARGED`, `q` | |
| POST | `/admissions` | A R N | `{ patientId, doctorId, reason, bedId?, admittedAt? }` | Opens the admission's bill. 409 if the patient is already admitted or the bed is not Available (safe under concurrent requests) |
| GET | `/admissions/:id` | All | | With patient, doctor, bed, bill (items, payments), discharge |
| POST | `/admissions/:id/bed` | A R N | `{ bedId }` | Allocate or move; the old bed becomes Available |
| POST | `/admissions/:id/discharge` | A D R | `{ finalDiagnosis, summary, advice?, followUpDate?, override?: { reason } }` | 409 `OUTSTANDING_BALANCE` (with `details.balance`) while dues remain. `override` is Admin-only (403 otherwise), needs a 5+ character reason and is written to the audit log. Releases the bed |

## Bills and payments

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/bills` | All | `status=UNPAID\|PARTIALLY_PAID\|PAID`, `q` (bill no., name, UHID) | Report list |
| GET | `/bills/:id` | All | | Items, payments, totals |
| POST | `/bills` | A B R | `{ patientId }` | Standalone outpatient bill |
| PATCH | `/bills/:id` | A B R | `{ discountPercent?, taxPercent? }` | Discount applies first, tax on the discounted amount |
| POST | `/bills/:id/items` | A B R | `{ rateCode, quantity, description? }` or `{ category, description, quantity, unitPrice }` | Category: CONSULTATION, ROOM, PROCEDURE, LAB, PHARMACY, OTHER |
| DELETE | `/bills/:id/items/:itemId` | A B R | | 409 if the total would fall below what is already paid |
| POST | `/bills/:id/room-charges` | A B R | `{ days? }` | Ward daily rate x days (default: nights since admission, min 1) |
| POST | `/bills/:id/payments` | A B R | `{ amount, mode: CASH\|CARD\|UPI\|BANK_TRANSFER\|INSURANCE, reference? }` | 400 `OVERPAYMENT` above the balance. Allowed after discharge to collect dues |

Charges are locked (409 `BILL_LOCKED`) once the admission is discharged. Every bill response carries `subtotal, discount, tax, total, paid, balance, paymentStatus`.

## Admin

| Method | Path | Roles | Body / query | Notes |
|---|---|---|---|---|
| GET | `/users` | A | | Never includes password hashes |
| POST | `/users` | A | `{ name, email, password (8+), role, doctorId? }` | `doctorId` links a Doctor login to its profile |
| PATCH | `/users/:id` | A | `{ active?, role? }` | Cannot disable or demote yourself |
| GET | `/rates` | All | | Charge rate list |
| POST | `/rates` | A | `{ code, name, category, unitPrice }` | |
| PATCH | `/rates/:id` | A | `{ name?, unitPrice? }` | |
| GET | `/audit-logs` | A | | Latest 200: discharges and overrides |
| GET | `/dashboard` | All | | `{ totalPatients, todaysAppointments, beds: { AVAILABLE, OCCUPIED, CLEANING, MAINTENANCE }, activeAdmissions, pendingDues, billsWithDues }` |
