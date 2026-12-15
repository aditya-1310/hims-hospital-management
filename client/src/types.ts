export type Role = 'ADMIN' | 'RECEPTION' | 'DOCTOR' | 'NURSE' | 'BILLING';
export interface User { id: number; name: string; email: string; role: Role; doctorId: number | null }
export interface Department { id: number; name: string }
export interface Doctor {
  id: number; name: string; speciality: string; phone: string | null; department: Department; departmentId: number;
  availableDays: number[]; startTime: string; endTime: string; slotMinutes: number; consultationFee: number; active: boolean;
}
export interface Patient {
  id: number; uhid: string; fullName: string; dateOfBirth: string | null; age: number | null; gender: 'MALE' | 'FEMALE' | 'OTHER';
  phone: string; address: string; emergencyContactName: string; emergencyContactPhone: string; createdAt: string;
}
export type AppointmentStatus = 'BOOKED' | 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED';
export interface PrescriptionItem { medicine: string; dosage: string; frequency: string; duration: string }
export interface Consultation { id: number; symptoms: string | null; diagnosis: string; notes: string | null; advice: string | null; prescription: PrescriptionItem[]; createdAt: string }
export interface Appointment {
  id: number; date: string; timeSlot: string; status: AppointmentStatus; reason: string | null;
  patient: Pick<Patient, 'id' | 'uhid' | 'fullName' | 'phone'>; doctor: Doctor; doctorId: number; consultation: Consultation | null;
}
export type BedStatus = 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'MAINTENANCE';
export interface Ward { id: number; name: string; type: string; dailyRate: number }
export interface Bed {
  id: number; bedNumber: string; status: BedStatus; ward: Ward; wardId: number;
  admissions: { id: number; admittedAt: string; patient: Pick<Patient, 'id' | 'uhid' | 'fullName'> }[];
}
export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
export interface BillItem { id: number; category: string; description: string; quantity: number; unitPrice: number; amount: number }
export interface Payment { id: number; amount: number; mode: string; reference: string | null; paidAt: string }
export interface Bill {
  id: number; billNo: string; patientId: number; admissionId: number | null; discountPercent: number; taxPercent: number;
  subtotal: number; discount: number; tax: number; total: number; paid: number; balance: number; paymentStatus: PaymentStatus;
  createdAt: string; items: BillItem[]; payments: Payment[];
  patient?: Pick<Patient, 'id' | 'uhid' | 'fullName'>;
  admission?: { id: number; status: AdmissionStatus; admittedAt: string; bed: (Bed & { ward: Ward }) | null } | null;
}
export type AdmissionStatus = 'ADMITTED' | 'DISCHARGED';
export interface Discharge {
  id: number; dischargedAt: string; finalDiagnosis: string; summary: string; advice: string | null; followUpDate: string | null;
  overrideUsed: boolean; overrideReason: string | null; balanceAtDischarge: number;
}
export interface Admission {
  id: number; status: AdmissionStatus; reason: string; admittedAt: string; dischargedAt: string | null; bedId: number | null;
  patient: Patient; doctor: Doctor; bed: (Bed & { ward: Ward }) | null; bill: Bill | null; discharge: Discharge | null;
}
export interface ChargeRate { id: number; code: string; name: string; category: string; unitPrice: number }
