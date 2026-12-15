# HIMS

The hospital's patient journey, from the front desk to discharge: who the patient is, when they are seen, where they sleep, what they owe and when they leave.

## People

**Patient**:
A person registered with the hospital, identified by a **UHID**.
_Avoid_: Client, case, customer

**UHID**:
The Unique Health ID given to a **Patient** at registration (UHID-000123); it never changes or gets reused.
_Avoid_: MRN, patient number

**Staff user**:
Someone who logs in to HIMS with exactly one **Role**.
_Avoid_: Account, operator

**Role**:
What a **Staff user** may do: Admin, Reception, Doctor, Nurse or Billing.

**Doctor**:
A clinician's profile with a department, speciality and **OPD hours**; it may be linked to one **Staff user** login.
_Avoid_: Physician, consultant (as a type of record)

## Outpatient (OPD)

**OPD hours**:
The weekdays and time window in which a **Doctor** sees outpatients, cut into **Slots**.

**Slot**:
One bookable start time inside a **Doctor**'s **OPD hours**, such as 10:15.

**Appointment**:
A **Patient** booked into one **Slot** of one **Doctor** on one date; at most one non-cancelled **Appointment** holds a given slot.
_Avoid_: Booking, visit (for the record itself)

**Consultation**:
The doctor's record of one **Appointment**: symptoms, diagnosis, notes, advice and **Prescription**. Saving it completes the **Appointment**.
_Avoid_: Visit note, encounter

**Prescription**:
The medicines a **Consultation** orders, each with dosage, frequency and duration.

## Inpatient (IPD)

**Admission**:
A **Patient**'s stay as an inpatient under an attending **Doctor**, from admission to **Discharge**; a patient has at most one active **Admission**.
_Avoid_: Stay, IPD case

**Ward**:
A group of **Beds** of one type (General, Semi-private, Private, ICU) sharing one daily room rate.

**Bed**:
A numbered place in a **Ward**: Available, Occupied, Cleaning or Maintenance. Only an **Admission** makes a bed Occupied, and only **Discharge** or a bed move frees it.

**Discharge**:
The end of an **Admission**: final diagnosis, summary, advice and follow-up, after which the **Bed** is Available again.

**Admin override**:
A **Discharge** an Admin allows while the **Bill** still has a **Balance due**, with a written reason that goes into the **Audit log**.
_Avoid_: Force discharge, waiver

## Money

**Bill**:
The itemised charges for one **Admission** (or a standalone outpatient visit), with its totals and **Payments**.
_Avoid_: Invoice

**Charge**:
One line on a **Bill**: a category (consultation, room, procedure, lab, pharmacy, other), quantity and unit price.
_Avoid_: Bill item (outside code), fee

**Charge rate**:
The configured sample price of a **Charge** that staff pick from when billing.

**Payment**:
Money received against a **Bill**, with its mode (cash, card, UPI, bank transfer, insurance).

**Balance due**:
A **Bill**'s grand total minus its **Payments**; it can never go below zero.
_Avoid_: Dues (in code), outstanding

**Audit log**:
The permanent record of every **Discharge**, including each **Admin override** and its reason.
