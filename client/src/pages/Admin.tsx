import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDateTime, money, titleCase } from '../format';
import type { ChargeRate, Department, Doctor, Role } from '../types';
import { Badge, Empty, ErrorBox, Field, Loading, PageHeader, fieldErrors, useToast } from '../ui';

const ROLES: Role[] = ['ADMIN', 'RECEPTION', 'DOCTOR', 'NURSE', 'BILLING'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface StaffUser { id: number; name: string; email: string; role: Role; active: boolean; doctor: { id: number; name: string } | null }

export function UsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<StaffUser[]>('/users') });
  const doctors = useQuery({ queryKey: ['doctors'], queryFn: () => api<Doctor[]>('/doctors') });
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'RECEPTION', doctorId: '' });
  const create = useMutation({
    mutationFn: () => api('/users', { method: 'POST', body: { ...form, doctorId: form.role === 'DOCTOR' && form.doctorId ? Number(form.doctorId) : null } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); setForm({ name: '', email: '', password: '', role: 'RECEPTION', doctorId: '' }); toast('User created'); },
  });
  const toggle = useMutation({
    mutationFn: (u: StaffUser) => api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); toast('User updated'); },
  });
  const errs = fieldErrors(create.error);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const unlinked = doctors.data?.filter((d) => !users.data?.some((u) => u.doctor?.id === d.id)) ?? [];

  return (
    <>
      <PageHeader title="Users" sub="Staff accounts and roles" />
      <form className="panel" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }}>
        <h2>Add a staff account</h2>
        <ErrorBox error={create.error} />
        <div className="form-grid">
          <Field label="Name" id="u-name" error={errs.name}><input id="u-name" required value={form.name} onChange={set('name')} /></Field>
          <Field label="Email" id="u-email" error={errs.email}><input id="u-email" type="email" required value={form.email} onChange={set('email')} /></Field>
          <Field label="Temporary password" id="u-pass" error={errs.password} hint="At least 8 characters">
            <input id="u-pass" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} />
          </Field>
          <Field label="Role" id="u-role"><select id="u-role" value={form.role} onChange={set('role')}>{ROLES.map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}</select></Field>
          {form.role === 'DOCTOR' && (
            <Field label="Doctor profile" id="u-doc" hint="Links the login to a doctor so they see their own appointments">
              <select id="u-doc" value={form.doctorId} onChange={set('doctorId')}>
                <option value="">Not linked</option>
                {unlinked.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
          )}
        </div>
        <div className="form-actions"><button className="btn btn-primary" type="submit" disabled={create.isPending}>Create user</button></div>
      </form>
      <ErrorBox error={users.error ?? toggle.error} />
      {users.isLoading && <Loading />}
      {users.data && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Doctor profile</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td><td>{u.email}</td><td>{titleCase(u.role)}</td><td>{u.doctor?.name}</td>
                  <td>{u.active ? <Badge status="AVAILABLE" label="Active" /> : <Badge status="CANCELLED" label="Disabled" />}</td>
                  <td>{u.id !== me?.id && <button className="btn btn-sm" onClick={() => toggle.mutate(u)}>{u.active ? 'Disable' : 'Enable'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const EMPTY_DOC = { name: '', departmentId: '', speciality: '', phone: '', availableDays: [1, 2, 3, 4, 5] as number[], startTime: '09:00', endTime: '13:00', slotMinutes: '15', consultationFee: '500' };

export function DoctorsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const doctors = useQuery({ queryKey: ['doctors'], queryFn: () => api<Doctor[]>('/doctors') });
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments') });
  const [form, setForm] = useState(EMPTY_DOC);
  const create = useMutation({
    mutationFn: () => api('/doctors', {
      method: 'POST',
      body: { ...form, departmentId: Number(form.departmentId), slotMinutes: Number(form.slotMinutes), consultationFee: Number(form.consultationFee), phone: form.phone || null },
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['doctors'] }); setForm(EMPTY_DOC); toast('Doctor added'); },
  });
  const toggle = useMutation({
    mutationFn: (d: Doctor) => api(`/doctors/${d.id}`, { method: 'PATCH', body: { active: !d.active } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['doctors'] }); toast('Doctor updated'); },
  });
  const errs = fieldErrors(create.error);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleDay = (d: number) => setForm((f) => ({ ...f, availableDays: f.availableDays.includes(d) ? f.availableDays.filter((x) => x !== d) : [...f.availableDays, d].sort() }));

  return (
    <>
      <PageHeader title="Doctors" sub="Profiles, departments and OPD hours" />
      <form className="panel" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }}>
        <h2>Add a doctor</h2>
        <ErrorBox error={create.error} />
        <div className="form-grid">
          <Field label="Name" id="d-name" error={errs.name}><input id="d-name" required value={form.name} onChange={set('name')} /></Field>
          <Field label="Department" id="d-dept" error={errs.departmentId}>
            <select id="d-dept" required value={form.departmentId} onChange={set('departmentId')}>
              <option value="">Select</option>
              {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Speciality" id="d-spec" error={errs.speciality}><input id="d-spec" required value={form.speciality} onChange={set('speciality')} /></Field>
          <Field label="Phone" id="d-phone" error={errs.phone}><input id="d-phone" type="tel" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="OPD start" id="d-start" error={errs.startTime}><input id="d-start" type="time" required value={form.startTime} onChange={set('startTime')} /></Field>
          <Field label="OPD end" id="d-end" error={errs.endTime}><input id="d-end" type="time" required value={form.endTime} onChange={set('endTime')} /></Field>
          <Field label="Slot length (minutes)" id="d-slot" error={errs.slotMinutes}><input id="d-slot" type="number" min={5} max={120} required value={form.slotMinutes} onChange={set('slotMinutes')} /></Field>
          <Field label="Consultation fee (₹)" id="d-fee" error={errs.consultationFee}><input id="d-fee" type="number" min={0} step="0.01" required value={form.consultationFee} onChange={set('consultationFee')} /></Field>
          <fieldset className="wide" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 6 }}>OPD days</legend>
            <div className="actions">
              {DAYS.map((d, i) => <label key={d} className="check"><input type="checkbox" checked={form.availableDays.includes(i)} onChange={() => toggleDay(i)} /> {d}</label>)}
            </div>
            {errs.availableDays && <small className="field-error">{errs.availableDays}</small>}
          </fieldset>
        </div>
        <div className="form-actions"><button className="btn btn-primary" type="submit" disabled={create.isPending}>Add doctor</button></div>
      </form>
      <ErrorBox error={doctors.error ?? toggle.error} />
      {doctors.isLoading && <Loading />}
      {doctors.data && doctors.data.length === 0 && <Empty>No doctors yet.</Empty>}
      {doctors.data && doctors.data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Department</th><th>Speciality</th><th>OPD</th><th className="num">Fee</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {doctors.data.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td><td>{d.department.name}</td><td>{d.speciality}</td>
                  <td>{d.availableDays.map((i) => DAYS[i]).join(', ')}<div className="muted">{d.startTime} to {d.endTime}, every {d.slotMinutes} min</div></td>
                  <td className="num">{money(d.consultationFee)}</td>
                  <td>{d.active ? <Badge status="AVAILABLE" label="Active" /> : <Badge status="CANCELLED" label="Inactive" />}</td>
                  <td><button className="btn btn-sm" onClick={() => toggle.mutate(d)}>{d.active ? 'Deactivate' : 'Activate'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function RatesPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const rates = useQuery({ queryKey: ['rates'], queryFn: () => api<ChargeRate[]>('/rates') });
  const [edits, setEdits] = useState<Record<number, string>>({});
  const save = useMutation({
    mutationFn: (r: ChargeRate) => api(`/rates/${r.id}`, { method: 'PATCH', body: { unitPrice: Number(edits[r.id]) } }),
    onSuccess: (_d, r) => { qc.invalidateQueries({ queryKey: ['rates'] }); setEdits(({ [r.id]: _omit, ...rest }) => rest); toast(`${r.name} rate updated`); },
  });
  return (
    <>
      <PageHeader title="Charge rates" sub="Sample prices used when adding bill items. Changes apply to new charges only." />
      <ErrorBox error={rates.error ?? save.error} />
      {rates.isLoading && <Loading />}
      {rates.data && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Code</th><th>Charge</th><th>Category</th><th className="num">Price (₹)</th><th></th></tr></thead>
            <tbody>
              {rates.data.map((r) => (
                <tr key={r.id}>
                  <td className="code">{r.code}</td><td>{r.name}</td><td>{titleCase(r.category)}</td>
                  <td className="num"><input aria-label={`Price for ${r.name}`} type="number" min={0} step="0.01" style={{ maxWidth: 130, textAlign: 'right' }}
                    value={edits[r.id] ?? String(r.unitPrice)} onChange={(e) => setEdits({ ...edits, [r.id]: e.target.value })} /></td>
                  <td>{edits[r.id] !== undefined && <button className="btn btn-sm btn-primary" onClick={() => save.mutate(r)}>Save</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface AuditEntry { id: number; userId: number; action: string; entity: string; entityId: number; details: Record<string, unknown> | null; createdAt: string }

export function AuditPage() {
  const logs = useQuery({ queryKey: ['audit'], queryFn: () => api<AuditEntry[]>('/audit-logs') });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<StaffUser[]>('/users') });
  const who = (id: number) => users.data?.find((u) => u.id === id)?.name ?? `User ${id}`;
  return (
    <>
      <PageHeader title="Audit log" sub="Discharges, including every Admin override of pending dues" />
      <ErrorBox error={logs.error} />
      {logs.isLoading && <Loading />}
      {logs.data && logs.data.length === 0 && <Empty>Nothing recorded yet.</Empty>}
      {logs.data && logs.data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
            <tbody>
              {logs.data.map((l) => (
                <tr key={l.id}>
                  <td>{fmtDateTime(l.createdAt)}</td>
                  <td>{who(l.userId)}</td>
                  <td>{l.action === 'DISCHARGE_OVERRIDE' ? <Badge status="UNPAID" label="Override discharge" /> : titleCase(l.action)}</td>
                  <td>{l.entity} #{l.entityId}</td>
                  <td>{l.details && 'reason' in l.details ? `${String(l.details.reason)} (balance ${money(Number(l.details.balance))})` : l.details && `Balance ${money(Number(l.details.balance))}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
