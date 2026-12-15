import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth, useCan } from '../auth';
import { fmtDate, fmtDateTime } from '../format';
import type { Appointment, PrescriptionItem } from '../types';
import { Badge, ErrorBox, Field, Loading, PageHeader, fieldErrors, useToast } from '../ui';
import { useAppointmentStatus } from './Appointments';

const BLANK_RX: PrescriptionItem = { medicine: '', dosage: '', frequency: '', duration: '' };

export function ConsultationPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const can = useCan();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: a, isLoading, error } = useQuery({ queryKey: ['appointment', id], queryFn: () => api<Appointment>(`/appointments/${id}`) });
  const change = useAppointmentStatus();
  const [form, setForm] = useState({ symptoms: '', diagnosis: '', notes: '', advice: '' });
  const [rx, setRx] = useState<PrescriptionItem[]>([]);
  const save = useMutation({
    mutationFn: () => api(`/appointments/${id}/consultation`, { method: 'POST', body: { ...form, prescription: rx } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['appointment', id] });
      qc.invalidateQueries({ queryKey: ['appointments'] });
      toast('Consultation saved and visit completed');
    },
  });
  const errs = fieldErrors(save.error);

  if (isLoading) return <Loading />;
  if (error || !a) return <ErrorBox error={error} />;
  const open = a.status !== 'CANCELLED' && a.status !== 'COMPLETED';
  const mayConsult = can('consult') && (user?.role !== 'DOCTOR' || user.doctorId === a.doctorId);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setRxField = (i: number, k: keyof PrescriptionItem, v: string) => setRx((r) => r.map((row, j) => (j === i ? { ...row, [k]: v } : row)));
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <>
      <PageHeader
        title={<>Consultation: <Link to={`/patients/${a.patient.id}`}>{a.patient.fullName}</Link></>}
        sub={<><span className="code">{a.patient.uhid}</span>, {fmtDate(a.date)} at {a.timeSlot} with {a.doctor.name} ({a.doctor.department.name}) <Badge status={a.status} /></>}
        actions={open && can('changeAppointment') && a.status !== 'CHECKED_IN' && (
          <button className="btn" onClick={() => change.mutate({ id: a.id, status: 'CHECKED_IN' })}>Check in</button>
        )}
      />
      {a.reason && <p className="notice">Reason for visit: {a.reason}</p>}
      <ErrorBox error={change.error} />

      {a.consultation ? (
        <section className="panel" aria-labelledby="c-h">
          <h2 id="c-h">Visit notes</h2>
          <dl className="meta">
            <div><dt>Symptoms</dt><dd>{a.consultation.symptoms || 'None recorded'}</dd></div>
            <div><dt>Diagnosis</dt><dd>{a.consultation.diagnosis}</dd></div>
            <div><dt>Notes</dt><dd>{a.consultation.notes || 'None'}</dd></div>
            <div><dt>Advice</dt><dd>{a.consultation.advice || 'None'}</dd></div>
            <div><dt>Recorded</dt><dd>{fmtDateTime(a.consultation.createdAt)}</dd></div>
          </dl>
          <h3 style={{ margin: '18px 0 8px' }}>Prescription</h3>
          {a.consultation.prescription.length === 0 ? <p className="muted">No medicines prescribed.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Duration</th></tr></thead>
                <tbody>{a.consultation.prescription.map((r, i) => <tr key={i}><td>{r.medicine}</td><td>{r.dosage}</td><td>{r.frequency}</td><td>{r.duration}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <div className="form-actions">
            {can('admit') && <Link className="btn" to={`/admissions/new?patientId=${a.patient.id}`}>Admit patient</Link>}
          </div>
        </section>
      ) : !open ? (
        <p className="empty">This appointment was cancelled; no consultation can be recorded.</p>
      ) : !mayConsult ? (
        <p className="empty">Waiting for the doctor to record this consultation.</p>
      ) : (
        <form className="panel" onSubmit={submit}>
          <h2>Record consultation</h2>
          <ErrorBox error={save.error} />
          <div className="form-grid">
            <Field label="Symptoms" id="symptoms"><textarea id="symptoms" maxLength={2000} value={form.symptoms} onChange={set('symptoms')} /></Field>
            <Field label="Diagnosis" id="diagnosis" error={errs.diagnosis}><textarea id="diagnosis" required maxLength={1000} value={form.diagnosis} onChange={set('diagnosis')} /></Field>
            <Field label="Notes" id="notes"><textarea id="notes" maxLength={2000} value={form.notes} onChange={set('notes')} /></Field>
            <Field label="Advice" id="advice"><textarea id="advice" maxLength={2000} value={form.advice} onChange={set('advice')} /></Field>
          </div>
          <h3 style={{ margin: '18px 0 8px' }}>Prescription</h3>
          {rx.map((row, i) => (
            <div className="inline-form" key={i} style={{ marginTop: 0, borderTop: 0, paddingTop: 6 }}>
              {(['medicine', 'dosage', 'frequency', 'duration'] as const).map((k) => (
                <div className={`field${k === 'medicine' ? ' grow' : ''}`} key={k}>
                  <label htmlFor={`rx-${i}-${k}`}>{k.charAt(0).toUpperCase() + k.slice(1)}</label>
                  <input id={`rx-${i}-${k}`} required value={row[k]} onChange={(e) => setRxField(i, k, e.target.value)} />
                </div>
              ))}
              <button type="button" className="btn btn-sm btn-danger" onClick={() => setRx((r) => r.filter((_, j) => j !== i))} aria-label={`Remove prescription row ${i + 1}`}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => setRx((r) => [...r, { ...BLANK_RX }])}>Add medicine</button>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={save.isPending}>Save and complete visit</button>
          </div>
        </form>
      )}
    </>
  );
}
