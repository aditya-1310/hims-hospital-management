import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useCan } from '../auth';
import { ageOf, fmtDate, fmtDateTime, money, titleCase } from '../format';
import type { Admission, Appointment, Bill, Patient } from '../types';
import { Badge, Empty, ErrorBox, Loading, PageHeader, useToast } from '../ui';

type Profile = Patient & { appointments: Appointment[]; admissions: Admission[]; bills: Bill[] };

const STAGES = ['Registered', 'Appointment', 'Consulted', 'Admitted', 'Billed', 'Discharged'];

// Where this patient is in the hospital journey, based on their records.
function stagesDone(p: Profile): boolean[] {
  const appts = p.appointments.filter((a) => a.status !== 'CANCELLED');
  const latest = p.admissions[0];
  return [
    true,
    appts.length > 0,
    appts.some((a) => a.consultation),
    !!latest,
    !!latest && p.bills.some((b) => b.admissionId === latest.id && b.total > 0),
    latest?.status === 'DISCHARGED',
  ];
}

export function JourneyRail({ done }: { done: boolean[] }) {
  const current = done.findIndex((d) => !d);
  return (
    <ol className="journey" aria-label="Patient journey">
      {STAGES.map((s, i) => (
        <li key={s} className={done[i] ? 'done' : i === current ? 'current' : ''} aria-current={i === current ? 'step' : undefined}>
          {s}
        </li>
      ))}
    </ol>
  );
}

export function PatientProfilePage() {
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: p, isLoading, error } = useQuery({ queryKey: ['patient', id], queryFn: () => api<Profile>(`/patients/${id}`) });
  const newBill = useMutation({
    mutationFn: () => api<Bill>('/bills', { method: 'POST', body: { patientId: Number(id) } }),
    onSuccess: (b) => { toast(`Bill ${b.billNo} created`); navigate(`/bills/${b.id}`); },
  });

  if (isLoading) return <Loading />;
  if (error || !p) return <ErrorBox error={error} />;
  const active = p.admissions.find((a) => a.status === 'ADMITTED');

  return (
    <>
      <PageHeader
        title={p.fullName}
        sub={<><span className="code">{p.uhid}</span>, {ageOf(p)} yrs, {titleCase(p.gender)}{active && <>, <Badge status="ADMITTED" label="Inpatient" /></>}</>}
        actions={
          <>
            {can('bookAppointment') && <Link className="btn btn-primary" to={`/appointments/new?patientId=${p.id}`}>Book appointment</Link>}
            {can('admit') && !active && <Link className="btn" to={`/admissions/new?patientId=${p.id}`}>Admit patient</Link>}
            {active && <Link className="btn" to={`/admissions/${active.id}`}>Open admission</Link>}
            {can('bill') && <button className="btn" onClick={() => newBill.mutate()} disabled={newBill.isPending}>New OPD bill</button>}
            {can('registerPatient') && <Link className="btn" to={`/patients/${p.id}/edit`}>Edit</Link>}
          </>
        }
      />
      <ErrorBox error={newBill.error} />
      <JourneyRail done={stagesDone(p)} />

      <section className="panel" aria-labelledby="details-h">
        <h2 id="details-h">Details</h2>
        <dl className="meta">
          <div><dt>Date of birth</dt><dd>{p.dateOfBirth ? fmtDate(p.dateOfBirth) : 'Not recorded'}</dd></div>
          <div><dt>Phone</dt><dd>{p.phone}</dd></div>
          <div><dt>Address</dt><dd>{p.address}</dd></div>
          <div><dt>Emergency contact</dt><dd>{p.emergencyContactName}, {p.emergencyContactPhone}</dd></div>
          <div><dt>Registered</dt><dd>{fmtDateTime(p.createdAt)}</dd></div>
        </dl>
      </section>

      <section className="panel" aria-labelledby="appt-h">
        <h2 id="appt-h">Appointments and consultations</h2>
        {p.appointments.length === 0 ? <Empty>No appointments yet.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Doctor</th><th>Reason</th><th>Diagnosis</th><th>Status</th></tr></thead>
              <tbody>
                {p.appointments.map((a) => (
                  <tr key={a.id}>
                    <td><Link to={`/appointments/${a.id}`}>{fmtDate(a.date)}, {a.timeSlot}</Link></td>
                    <td>{a.doctor.name}<div className="muted">{a.doctor.department.name}</div></td>
                    <td>{a.reason}</td>
                    <td>{a.consultation?.diagnosis}</td>
                    <td><Badge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="adm-h">
        <h2 id="adm-h">Admissions and discharges</h2>
        {p.admissions.length === 0 ? <Empty>No admissions.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Admitted</th><th>Doctor</th><th>Bed</th><th>Reason</th><th>Discharge</th><th>Status</th></tr></thead>
              <tbody>
                {p.admissions.map((a) => (
                  <tr key={a.id}>
                    <td><Link to={`/admissions/${a.id}`}>{fmtDateTime(a.admittedAt)}</Link></td>
                    <td>{a.doctor.name}</td>
                    <td>{a.bed ? `${a.bed.bedNumber}, ${a.bed.ward.name}` : 'Not allocated'}</td>
                    <td>{a.reason}</td>
                    <td>{a.discharge ? <>{a.discharge.finalDiagnosis}<div className="muted">{fmtDateTime(a.discharge.dischargedAt)}</div></> : ''}</td>
                    <td><Badge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="bills-h">
        <h2 id="bills-h">Bills</h2>
        {p.bills.length === 0 ? <Empty>No bills.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Bill</th><th>Type</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
              <tbody>
                {p.bills.map((b) => (
                  <tr key={b.id}>
                    <td><Link to={b.admissionId ? `/admissions/${b.admissionId}` : `/bills/${b.id}`}>{b.billNo}</Link></td>
                    <td>{b.admissionId ? 'Inpatient' : 'Outpatient'}</td>
                    <td className="num">{money(b.total)}</td>
                    <td className="num">{money(b.balance)}</td>
                    <td><Badge status={b.paymentStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
