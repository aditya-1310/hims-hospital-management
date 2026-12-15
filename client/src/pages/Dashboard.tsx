import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { money, todayIST } from '../format';
import type { Admission, Appointment, BedStatus } from '../types';
import { Badge, Empty, ErrorBox, Loading, PageHeader } from '../ui';

interface Summary { totalPatients: number; todaysAppointments: number; beds: Record<BedStatus, number>; activeAdmissions: number; pendingDues: number; billsWithDues: number }

const BED_COLORS: Record<BedStatus, string> = { OCCUPIED: 'var(--bad)', AVAILABLE: 'var(--ok)', CLEANING: '#d69e2e', MAINTENANCE: 'var(--muted)' };

export function DashboardPage() {
  const { user } = useAuth();
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Summary>('/dashboard') });
  const today = todayIST();
  const appts = useQuery({
    queryKey: ['appointments', { date: today, mine: user?.role === 'DOCTOR' }],
    queryFn: () => api<{ data: Appointment[] }>(`/appointments${qs({ date: today, mine: user?.role === 'DOCTOR' ? 'true' : undefined })}`),
  });
  const inpatients = useQuery({ queryKey: ['admissions', 'ADMITTED'], queryFn: () => api<{ data: Admission[] }>('/admissions?status=ADMITTED') });

  const s = summary.data;
  const bedTotal = s ? Object.values(s.beds).reduce((a, b) => a + b, 0) : 0;

  return (
    <>
      <PageHeader title="Dashboard" sub={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })} />
      <ErrorBox error={summary.error} />
      {summary.isLoading && <Loading />}
      {s && (
        <section className="board" aria-label="Summary">
          <div><Link to="/patients"><span className="value">{s.totalPatients}</span><span className="label">Registered patients</span></Link></div>
          <div><Link to="/appointments"><span className="value">{s.todaysAppointments}</span><span className="label">Appointments today</span></Link></div>
          <div>
            <Link to="/beds">
              <span className="value">{s.beds.OCCUPIED}<span className="muted" style={{ fontSize: '1rem', fontWeight: 500 }}> / {bedTotal}</span></span>
              <span className="label">Beds occupied, {s.beds.AVAILABLE} available</span>
            </Link>
            <div className="occupancy" role="img" aria-label={`${s.beds.OCCUPIED} occupied, ${s.beds.AVAILABLE} available, ${s.beds.CLEANING} cleaning, ${s.beds.MAINTENANCE} in maintenance`}>
              {(Object.keys(BED_COLORS) as BedStatus[]).map((k) => (
                <span key={k} style={{ width: `${bedTotal ? (s.beds[k] / bedTotal) * 100 : 0}%`, background: BED_COLORS[k] }} />
              ))}
            </div>
          </div>
          <div><Link to="/admissions"><span className="value">{s.activeAdmissions}</span><span className="label">Active admissions</span></Link></div>
          <div><Link to="/bills?status=UNPAID"><span className="value">{money(s.pendingDues)}</span><span className="label">Pending dues on {s.billsWithDues} bills</span></Link></div>
        </section>
      )}

      <div className="grid-2">
        <section className="panel" aria-labelledby="today-h">
          <div className="panel-head">
            <h2 id="today-h">{user?.role === 'DOCTOR' ? 'My appointments today' : 'Appointments today'}</h2>
            <Link to="/appointments" className="btn btn-sm">All appointments</Link>
          </div>
          {appts.isLoading && <Loading />}
          {appts.data && appts.data.data.length === 0 && <Empty>No appointments today.</Empty>}
          {appts.data && appts.data.data.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Patient</th><th>Doctor</th><th>Status</th></tr></thead>
                <tbody>
                  {appts.data.data.map((a) => (
                    <tr key={a.id}>
                      <td><Link to={`/appointments/${a.id}`}>{a.timeSlot}</Link></td>
                      <td>{a.patient.fullName}</td>
                      <td>{a.doctor.name}</td>
                      <td><Badge status={a.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="panel" aria-labelledby="inp-h">
          <div className="panel-head">
            <h2 id="inp-h">Current inpatients</h2>
            <Link to="/beds" className="btn btn-sm">Bed board</Link>
          </div>
          {inpatients.isLoading && <Loading />}
          {inpatients.data && inpatients.data.data.length === 0 && <Empty>No patients are admitted.</Empty>}
          {inpatients.data && inpatients.data.data.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Patient</th><th>Bed</th><th className="num">Balance</th></tr></thead>
                <tbody>
                  {inpatients.data.data.map((a) => (
                    <tr key={a.id}>
                      <td><Link to={`/admissions/${a.id}`}>{a.patient.fullName}</Link></td>
                      <td>{a.bed ? a.bed.bedNumber : <span className="muted">Not allocated</span>}</td>
                      <td className="num">{money(a.bill?.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
