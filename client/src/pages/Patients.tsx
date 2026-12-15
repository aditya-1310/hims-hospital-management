import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api';
import { useCan } from '../auth';
import { ageOf, fmtDate, titleCase } from '../format';
import type { Patient } from '../types';
import { Badge, Empty, ErrorBox, Field, Loading, PageHeader, fieldErrors, useToast } from '../ui';

export function PatientsPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? 1);
  const { data, isLoading, error } = useQuery({
    queryKey: ['patients', q, page],
    queryFn: () => api<{ data: (Patient & { admissions: { id: number }[] })[]; total: number; pageSize: number }>(`/patients${qs({ q, page })}`),
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Patients"
        sub={data ? `${data.total} registered` : undefined}
        actions={can('registerPatient') && <Link className="btn btn-primary" to="/patients/new">Register patient</Link>}
      />
      <div className="filters">
        <div className="field grow">
          <label htmlFor="q">Search patients</label>
          <input id="q" type="search" placeholder="Name, UHID or phone" value={q} onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {})} />
        </div>
      </div>
      <ErrorBox error={error} />
      {isLoading && <Loading />}
      {data && data.data.length === 0 && (
        <Empty>{q ? `No patients match “${q}”.` : 'No patients yet. Register the first one to get started.'}</Empty>
      )}
      {data && data.data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>UHID</th><th>Name</th><th>Age / gender</th><th>Phone</th><th>Status</th><th>Registered</th></tr></thead>
            <tbody>
              {data.data.map((p) => (
                <tr key={p.id}>
                  <td className="code">{p.uhid}</td>
                  <td><Link to={`/patients/${p.id}`}>{p.fullName}</Link></td>
                  <td>{ageOf(p) ?? ''} / {titleCase(p.gender)}</td>
                  <td>{p.phone}</td>
                  <td>{p.admissions.length > 0 ? <Badge status="ADMITTED" label="Inpatient" /> : <span className="muted">Outpatient</span>}</td>
                  <td>{fmtDate(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="form-actions">
          <button className="btn btn-sm" disabled={page <= 1} onClick={() => setParams({ ...(q && { q }), page: String(page - 1) })}>Previous</button>
          <span className="muted">Page {page} of {pages}</span>
          <button className="btn btn-sm" disabled={page >= pages} onClick={() => setParams({ ...(q && { q }), page: String(page + 1) })}>Next</button>
        </div>
      )}
    </>
  );
}

const EMPTY = { fullName: '', dateOfBirth: '', age: '', gender: '', phone: '', address: '', emergencyContactName: '', emergencyContactPhone: '' };

export function PatientFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const existing = useQuery({ queryKey: ['patient', id], queryFn: () => api<Patient>(`/patients/${id}`), enabled: editing });
  useEffect(() => {
    const p = existing.data;
    if (p) setForm({ ...p, dateOfBirth: p.dateOfBirth?.slice(0, 10) ?? '', age: p.age?.toString() ?? '' });
  }, [existing.data]);

  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, dateOfBirth: form.dateOfBirth || null, age: form.age === '' ? null : Number(form.age) };
      return editing ? api<Patient>(`/patients/${id}`, { method: 'PATCH', body }) : api<Patient>('/patients', { method: 'POST', body });
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['patients'] });
      qc.invalidateQueries({ queryKey: ['patient', String(p.id)] });
      toast(editing ? 'Patient details saved' : `Patient registered with ${p.uhid}`);
      navigate(`/patients/${p.id}`);
    },
  });
  const errs = fieldErrors(save.error);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title={editing ? 'Edit patient' : 'Register patient'} sub={editing ? existing.data?.uhid : 'A UHID is generated when you save.'} />
      {editing && existing.isLoading ? <Loading /> : (
        <form className="panel" onSubmit={submit}>
          <ErrorBox error={save.error} />
          <div className="form-grid">
            <Field label="Full name" id="fullName" error={errs.fullName}>
              <input id="fullName" required maxLength={120} value={form.fullName} onChange={set('fullName')} />
            </Field>
            <Field label="Date of birth" id="dateOfBirth" error={errs.dateOfBirth} hint="Or enter age if unknown">
              <input id="dateOfBirth" type="date" max={today} value={form.dateOfBirth} onChange={set('dateOfBirth')} required={!form.age} />
            </Field>
            <Field label="Age" id="age" error={errs.age}>
              <input id="age" type="number" min={0} max={130} value={form.age} onChange={set('age')} required={!form.dateOfBirth} />
            </Field>
            <Field label="Gender" id="gender" error={errs.gender}>
              <select id="gender" required value={form.gender} onChange={set('gender')}>
                <option value="">Select</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </Field>
            <Field label="Phone" id="phone" error={errs.phone}>
              <input id="phone" type="tel" required pattern="[0-9+\-\s]{7,15}" value={form.phone} onChange={set('phone')} />
            </Field>
            <Field label="Address" id="address" error={errs.address}>
              <input id="address" required maxLength={300} value={form.address} onChange={set('address')} />
            </Field>
            <Field label="Emergency contact name" id="ecn" error={errs.emergencyContactName}>
              <input id="ecn" required maxLength={120} value={form.emergencyContactName} onChange={set('emergencyContactName')} />
            </Field>
            <Field label="Emergency contact phone" id="ecp" error={errs.emergencyContactPhone}>
              <input id="ecp" type="tel" required pattern="[0-9+\-\s]{7,15}" value={form.emergencyContactPhone} onChange={set('emergencyContactPhone')} />
            </Field>
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={save.isPending}>{editing ? 'Save changes' : 'Register patient'}</button>
            <button className="btn" type="button" onClick={() => navigate(-1)}>Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}
