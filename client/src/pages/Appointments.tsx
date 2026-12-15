import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api';
import { useAuth, useCan } from '../auth';
import { doctorLabel, fmtDate, todayIST } from '../format';
import { PatientPicker, usePatient } from '../PatientPicker';
import type { Appointment, AppointmentStatus, Doctor, Patient } from '../types';
import { Badge, ConfirmDialog, Empty, ErrorBox, Field, Loading, PageHeader, fieldErrors, useToast } from '../ui';

const STATUSES: AppointmentStatus[] = ['BOOKED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'];
const ACTIONS: Partial<Record<AppointmentStatus, { to: AppointmentStatus; label: string }[]>> = {
  BOOKED: [{ to: 'CONFIRMED', label: 'Confirm' }, { to: 'CHECKED_IN', label: 'Check in' }],
  CONFIRMED: [{ to: 'CHECKED_IN', label: 'Check in' }],
};

export function useDoctors() {
  return useQuery({ queryKey: ['doctors'], queryFn: () => api<Doctor[]>('/doctors') });
}

export function useAppointmentStatus() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: AppointmentStatus }) =>
      api<Appointment>(`/appointments/${id}/status`, { method: 'PATCH', body: { status } }),
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['appointment', String(a.id)] });
      toast(a.status === 'CANCELLED' ? 'Appointment cancelled' : `Marked ${a.status === 'CHECKED_IN' ? 'checked in' : 'confirmed'}`);
    },
  });
}

export function AppointmentsPage() {
  const { user } = useAuth();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? todayIST();
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const isDoctor = user?.role === 'DOCTOR';
  const mine = params.get('mine') ? params.get('mine') === 'true' : isDoctor;
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };

  const list = useQuery({
    queryKey: ['appointments', { date, status, q, mine }],
    queryFn: () => api<{ data: Appointment[] }>(`/appointments${qs({ date, status, q, mine: mine ? 'true' : undefined })}`),
  });
  const change = useAppointmentStatus();
  const [cancelling, setCancelling] = useState<Appointment | null>(null);

  return (
    <>
      <PageHeader
        title="Appointments"
        sub="Outpatient (OPD) visits by day"
        actions={can('bookAppointment') && <Link className="btn btn-primary" to="/appointments/new">Book appointment</Link>}
      />
      <div className="filters">
        <div className="field">
          <label htmlFor="f-date">Date</label>
          <input id="f-date" type="date" value={date} onChange={(e) => setParam('date', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="f-status">Status</label>
          <select id="f-status" value={status} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase().replace('_', ' ')}</option>)}
          </select>
        </div>
        <div className="field grow">
          <label htmlFor="f-q">Search</label>
          <input id="f-q" type="search" placeholder="Patient name or UHID" value={q} onChange={(e) => setParam('q', e.target.value)} />
        </div>
        {isDoctor && (
          <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setParam('mine', String(e.target.checked))} /> Only my patients</label>
        )}
      </div>
      <ErrorBox error={list.error ?? change.error} />
      {list.isLoading && <Loading />}
      {list.data && list.data.data.length === 0 && <Empty>No appointments on {fmtDate(`${date}T00:00:00Z`)} for these filters.</Empty>}
      {list.data && list.data.data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Patient</th><th>Doctor</th><th>Reason</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {list.data.data.map((a) => {
                const open = a.status !== 'CANCELLED' && a.status !== 'COMPLETED';
                return (
                  <tr key={a.id}>
                    <td className="code">{a.timeSlot}</td>
                    <td><Link to={`/patients/${a.patient.id}`}>{a.patient.fullName}</Link><div className="muted">{a.patient.uhid}</div></td>
                    <td>{a.doctor.name}<div className="muted">{a.doctor.department.name}</div></td>
                    <td>{a.reason}</td>
                    <td><Badge status={a.status} /></td>
                    <td>
                      <div className="cell-actions">
                        {can('changeAppointment') && (ACTIONS[a.status] ?? []).map((act) => (
                          <button key={act.to} className="btn btn-sm" disabled={change.isPending} onClick={() => change.mutate({ id: a.id, status: act.to })}>{act.label}</button>
                        ))}
                        {open && can('consult') && <Link className="btn btn-sm btn-primary" to={`/appointments/${a.id}`}>Open consultation</Link>}
                        {!open && <Link className="btn btn-sm" to={`/appointments/${a.id}`}>View</Link>}
                        {open && can('changeAppointment') && <button className="btn btn-sm btn-danger" onClick={() => setCancelling(a)}>Cancel</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={!!cancelling}
        title="Cancel this appointment?"
        confirmLabel="Cancel appointment"
        busy={change.isPending}
        onCancel={() => setCancelling(null)}
        onConfirm={() => cancelling && change.mutate({ id: cancelling.id, status: 'CANCELLED' }, { onSettled: () => setCancelling(null) })}
      >
        {cancelling && <>{cancelling.patient.fullName} with {cancelling.doctor.name} at {cancelling.timeSlot}. The slot becomes free for others.</>}
      </ConfirmDialog>
    </>
  );
}

export function BookAppointmentPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const preset = usePatient(params.get('patientId'));
  const [picked, setPicked] = useState<Patient | null | undefined>(undefined);
  const patient = picked === undefined ? preset.data ?? null : picked;
  const doctors = useDoctors();
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(todayIST());
  const [slot, setSlot] = useState('');
  const [reason, setReason] = useState('');

  const slots = useQuery({
    queryKey: ['slots', doctorId, date],
    queryFn: () => api<{ time: string; available: boolean }[]>(`/doctors/${doctorId}/slots${qs({ date })}`),
    enabled: !!doctorId && !!date,
  });
  const book = useMutation({
    mutationFn: () => api<Appointment>('/appointments', { method: 'POST', body: { patientId: patient?.id, doctorId: Number(doctorId), date, timeSlot: slot, reason } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['slots'] });
      toast('Appointment booked');
      navigate(`/appointments?date=${date}`);
    },
    onError: () => qc.invalidateQueries({ queryKey: ['slots'] }),
  });
  const errs = fieldErrors(book.error);
  const submit = (e: FormEvent) => { e.preventDefault(); book.mutate(); };
  const doctor = doctors.data?.find((d) => String(d.id) === doctorId);

  return (
    <>
      <PageHeader title="Book appointment" />
      <form className="panel" onSubmit={submit}>
        <ErrorBox error={book.error} />
        {params.get('patientId') && preset.isLoading ? <Loading /> : <PatientPicker value={patient} onChange={setPicked} />}
        <div className="form-grid" style={{ marginTop: 14 }}>
          <Field label="Doctor" id="doctor" error={errs.doctorId}>
            <select id="doctor" required value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setSlot(''); }}>
              <option value="">Select a doctor</option>
              {doctors.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{doctorLabel(d)}</option>)}
            </select>
          </Field>
          <Field label="Date" id="date" error={errs.date}>
            <input id="date" type="date" required min={todayIST()} value={date} onChange={(e) => { setDate(e.target.value); setSlot(''); }} />
          </Field>
          {doctor && (
            <div className="field"><span className="muted" style={{ fontSize: '0.85rem' }}>Department</span><strong>{doctor.department.name}</strong>
              <small className="muted">Hours {doctor.startTime} to {doctor.endTime}</small></div>
          )}
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: '16px 0 0' }}>
          <legend style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 8 }}>Time slot</legend>
          {!doctorId && <p className="muted">Choose a doctor and date to see free slots.</p>}
          {slots.isLoading && <Loading label="Checking slots" />}
          {slots.data && slots.data.length === 0 && <Empty>The doctor does not see patients on this day.</Empty>}
          {slots.data && slots.data.length > 0 && (
            <div className="slots">
              {slots.data.map((s) => (
                <button key={s.time} type="button" className="slot" disabled={!s.available} aria-pressed={slot === s.time}
                  title={s.available ? 'Free' : 'Already booked'} onClick={() => setSlot(s.time)}>{s.time}</button>
              ))}
            </div>
          )}
        </fieldset>
        <div className="form-grid" style={{ marginTop: 14 }}>
          <Field label="Reason for visit" id="reason" error={errs.reason}>
            <textarea id="reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" type="submit" disabled={!patient || !slot || book.isPending}>Book appointment</button>
          <button className="btn" type="button" onClick={() => navigate(-1)}>Cancel</button>
        </div>
      </form>
    </>
  );
}
