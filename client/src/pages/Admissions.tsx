import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api';
import { useCan } from '../auth';
import { doctorLabel, fmtDateTime, money } from '../format';
import { PatientPicker, usePatient } from '../PatientPicker';
import type { Admission, Bed, Patient } from '../types';
import { Badge, Empty, ErrorBox, Field, Loading, PageHeader, fieldErrors, useToast } from '../ui';
import { useDoctors } from './Appointments';

export const bedLabel = (b: Bed) => `${b.bedNumber}, ${b.ward.name} (${money(b.ward.dailyRate).replace('.00', '')}/day)`;

export function useAvailableBeds() {
  return useQuery({ queryKey: ['beds', 'AVAILABLE'], queryFn: () => api<Bed[]>('/beds?status=AVAILABLE') });
}

export function AdmissionsPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'ADMITTED';
  const q = params.get('q') ?? '';
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    setParams(next, { replace: true });
  };
  const list = useQuery({
    queryKey: ['admissions', status, q],
    queryFn: () => api<{ data: Admission[] }>(`/admissions${qs({ status: status === 'ALL' ? undefined : status, q })}`),
  });

  return (
    <>
      <PageHeader title="Inpatients" sub="IPD admissions" actions={can('admit') && <Link className="btn btn-primary" to="/admissions/new">Admit patient</Link>} />
      <div className="filters">
        <div className="field">
          <label htmlFor="a-status">Show</label>
          <select id="a-status" value={status} onChange={(e) => set('status', e.target.value)}>
            <option value="ADMITTED">Currently admitted</option>
            <option value="DISCHARGED">Discharged</option>
            <option value="ALL">All admissions</option>
          </select>
        </div>
        <div className="field grow">
          <label htmlFor="a-q">Search</label>
          <input id="a-q" type="search" placeholder="Patient name or UHID" value={q} onChange={(e) => set('q', e.target.value)} />
        </div>
      </div>
      <ErrorBox error={list.error} />
      {list.isLoading && <Loading />}
      {list.data && list.data.data.length === 0 && <Empty>No admissions match these filters.</Empty>}
      {list.data && list.data.data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Patient</th><th>Admitted</th><th>Doctor</th><th>Bed</th><th className="num">Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.data.data.map((a) => (
                <tr key={a.id}>
                  <td>{a.patient.fullName}<div className="muted">{a.patient.uhid}</div></td>
                  <td>{fmtDateTime(a.admittedAt)}</td>
                  <td>{a.doctor.name}<div className="muted">{a.doctor.department.name}</div></td>
                  <td>{a.bed ? `${a.bed.bedNumber}, ${a.bed.ward.name}` : <Badge status="CLEANING" label="Needs bed" />}</td>
                  <td className="num">{money(a.bill?.balance)}</td>
                  <td><Badge status={a.status} /></td>
                  <td><Link className="btn btn-sm" to={`/admissions/${a.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function AdmitPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const preset = usePatient(params.get('patientId'));
  const [picked, setPicked] = useState<Patient | null | undefined>(undefined);
  const patient = picked === undefined ? preset.data ?? null : picked;
  const doctors = useDoctors();
  const beds = useAvailableBeds();
  const [doctorId, setDoctorId] = useState('');
  const [reason, setReason] = useState('');
  const [bedId, setBedId] = useState('');

  const admit = useMutation({
    mutationFn: () => api<Admission>('/admissions', {
      method: 'POST',
      body: { patientId: patient?.id, doctorId: Number(doctorId), reason, bedId: bedId ? Number(bedId) : null },
    }),
    onSuccess: (a) => {
      for (const k of ['admissions', 'beds', 'dashboard', 'patient']) qc.invalidateQueries({ queryKey: [k] });
      toast(`Patient admitted${a.bed ? ` to bed ${a.bed.bedNumber}` : ''}`);
      navigate(`/admissions/${a.id}`);
    },
    onError: () => qc.invalidateQueries({ queryKey: ['beds'] }),
  });
  const errs = fieldErrors(admit.error);
  const submit = (e: FormEvent) => { e.preventDefault(); admit.mutate(); };
  const doctor = doctors.data?.find((d) => String(d.id) === doctorId);

  return (
    <>
      <PageHeader title="Admit patient" sub="Creates an inpatient admission and opens its bill." />
      <form className="panel" onSubmit={submit}>
        <ErrorBox error={admit.error} />
        {params.get('patientId') && preset.isLoading ? <Loading /> : <PatientPicker value={patient} onChange={setPicked} />}
        <div className="form-grid" style={{ marginTop: 14 }}>
          <Field label="Attending doctor" id="adm-doctor" error={errs.doctorId}>
            <select id="adm-doctor" required value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">Select a doctor</option>
              {doctors.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{doctorLabel(d)}</option>)}
            </select>
          </Field>
          <div className="field">
            <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Department</span>
            <span>{doctor ? doctor.department.name : <span className="muted">From the attending doctor</span>}</span>
          </div>
          <Field label="Bed" id="adm-bed" hint={beds.data ? `${beds.data.length} beds available` : undefined}>
            <select id="adm-bed" value={bedId} onChange={(e) => setBedId(e.target.value)}>
              <option value="">Allocate later</option>
              {beds.data?.map((b) => <option key={b.id} value={b.id}>{bedLabel(b)}</option>)}
            </select>
          </Field>
          <Field label="Reason for admission" id="adm-reason" error={errs.reason}>
            <textarea id="adm-reason" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" type="submit" disabled={!patient || admit.isPending}>Admit patient</button>
          <button className="btn" type="button" onClick={() => navigate(-1)}>Cancel</button>
        </div>
      </form>
    </>
  );
}
