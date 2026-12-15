// The hospital runs on Indian Standard Time; "today" means today in IST.
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

// True when the slot on that date has already started, in IST.
export function isPastSlot(date: string, slot: string, now = new Date()): boolean {
  const today = todayIST(now);
  if (date !== today) return date < today;
  const nowHHMM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return slot < nowHHMM;
}

// "2026-12-18" -> Date at UTC midnight, matching Postgres DATE columns.
export const dateOnly = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const toHHMM = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

export function slotsFor(doctor: { startTime: string; endTime: string; slotMinutes: number }): string[] {
  const out: string[] = [];
  for (let t = toMinutes(doctor.startTime); t + doctor.slotMinutes <= toMinutes(doctor.endTime); t += doctor.slotMinutes) {
    out.push(toHHMM(t));
  }
  return out;
}
