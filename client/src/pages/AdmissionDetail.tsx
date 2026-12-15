import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useCan } from '../auth';
import { ageOf, fmtDate, fmtDateTime, money, titleCase } from '../format';
import { BillPanel } from '../BillPanel';
import type { Admission } from '../types';
import { Badge, ConfirmDialog, ErrorBox, Field, Loading, PageHeader, fieldErrors, useToast } from '../ui';
import { bedLabel, useAvailableBeds } from './Admissions';

export function AdmissionDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: a, isLoading, error } = useQuery({ queryKey: ['admission', id], queryFn: () => api<Admission>(`/admissions/${id}`) });
  const beds = useAvailableBeds();
  const [bedId, setBedId] = useState('');
  const refresh = () => { for (const k of ['admission', 'admissions', 'beds', 'dashboard', 'patient', 'bills']) qc.invalidateQueries({ queryKey: [k] }); };

  const moveBed = useMutation({
    mutationFn: () => api<Admission>(`/admissions/${id}/bed`, { method: 'POST', body: { bedId: Number(bedId) } }),
    onSuccess: (r) => { refresh(); setBedId(''); toast(`Bed ${r.bed?.bedNumber} allocated`); },
    onError: () => qc.invalidateQueries({ queryKey: ['beds'] }),
  });

  if (isLoading) return <Loading />;
  if (error || !a) return <ErrorBox error={error} />;
  const admitted = a.status === 'ADMITTED';
  const nights = Math.max(1, Math.ceil((Date.now() - new Date(a.admittedAt).getTime()) / 86_400_000));

  return (
    <>
      <PageHeader
        title={<Link to={`/patients/${a.patient.id}`}>{a.patient.fullName}</Link>}
        sub={<><span className="code">{a.patient.uhid}</span>, {ageOf(a.patient)} yrs, {titleCase(a.patient.gender)} <Badge status={a.status} /></>}
      />
      <div className="grid-2">
        <div>
          <section className="panel" aria-labelledby="adm-h">
            <h2 id="adm-h">Admission</h2>
            <dl className="meta">
              <div><dt>Admitted</dt><dd>{fmtDateTime(a.admittedAt)}</dd></div>
              <div><dt>Attending doctor</dt><dd>{a.doctor.name}</dd></div>
              <div><dt>Department</dt><dd>{a.doctor.department.name}</dd></div>
              <div><dt>Bed</dt><dd>{a.bed ? `${a.bed.bedNumber}, ${a.bed.ward.name}` : <Badge status="CLEANING" label="Not allocated" />}</dd></div>
              <div><dt>Reason</dt><dd>{a.reason}</dd></div>
              {a.dischargedAt && <div><dt>Discharged</dt><dd>{fmtDateTime(a.dischargedAt)}</dd></div>}
            </dl>
            {admitted && can('admit') && (
              <form className="inline-form" onSubmit={(e) => { e.preventDefault(); moveBed.mutate(); }}>
                <div className="field grow">
                  <label htmlFor="move-bed">{a.bed ? 'Move to another bed' : 'Allocate a bed'}</label>
                  <select id="move-bed" required value={bedId} onChange={(e) => setBedId(e.target.value)}>
                    <option value="">Select an available bed</option>
                    {beds.data?.map((b) => <option key={b.id} value={b.id}>{bedLabel(b)}</option>)}
                  </select>
                </div>
                <button className="btn" type="submit" disabled={moveBed.isPending}>{a.bed ? 'Move bed' : 'Allocate bed'}</button>
              </form>
            )}
            <ErrorBox error={moveBed.error} />
          </section>
          {a.bill && <BillPanel bill={a.bill} locked={!admitted} hasBed={!!a.bed} nights={nights} />}
        </div>
        <DischargePanel admission={a} onDone={refresh} />
      </div>
    </>
  );
}

function DischargePanel({ admission: a, onDone }: { admission: Admission; onDone: () => void }) {
  const can = useCan();
  const toast = useToast();
  const [form, setForm] = useState({ finalDiagnosis: '', summary: '', advice: '', followUpDate: '' });
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const balance = a.bill?.balance ?? 0;

  const discharge = useMutation({
    mutationFn: () => api<Admission>(`/admissions/${a.id}/discharge`, {
      method: 'POST',
      body: {
        ...form,
        advice: form.advice || null,
        followUpDate: form.followUpDate || null,
        ...(override && balance > 0 && { override: { reason: overrideReason } }),
      },
    }),
    onSuccess: () => { onDone(); toast('Patient discharged and bed released'); },
    onSettled: () => setConfirming(false),
  });
  const errs = fieldErrors(discharge.error);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (a.discharge) {
    const d = a.discharge;
    return (
      <section className="panel" aria-labelledby="dis-h">
        <h2 id="dis-h">Discharge summary</h2>
        {d.overrideUsed && (
          <p className="notice">Discharged by Admin override with {money(d.balanceAtDischarge)} outstanding. Reason: {d.overrideReason}</p>
        )}
        <dl className="meta" style={{ gridTemplateColumns: '1fr' }}>
          <div><dt>Discharged</dt><dd>{fmtDateTime(d.dischargedAt)}</dd></div>
          <div><dt>Final diagnosis</dt><dd>{d.finalDiagnosis}</dd></div>
          <div><dt>Summary</dt><dd>{d.summary}</dd></div>
          <div><dt>Advice</dt><dd>{d.advice || 'None'}</dd></div>
          <div><dt>Follow-up</dt><dd>{d.followUpDate ? fmtDate(d.followUpDate) : 'Not scheduled'}</dd></div>
        </dl>
      </section>
    );
  }
  if (!can('discharge')) return null;

  const submit = (e: FormEvent) => { e.preventDefault(); setConfirming(true); };
  return (
    <section className="panel" aria-labelledby="dis-h">
      <h2 id="dis-h">Discharge</h2>
      {balance > 0
        ? <p className="notice">Outstanding balance {money(balance)} of {money(a.bill?.total)}. Discharge is blocked until the bill is settled{can('override') ? ', unless you use the Admin override below' : ''}.</p>
        : <p className="notice ok">Bill settled: {money(a.bill?.total)} paid in full.</p>}
      <ErrorBox error={discharge.error} />
      <form onSubmit={submit}>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <Field label="Final diagnosis" id="d-diag" error={errs.finalDiagnosis}>
            <textarea id="d-diag" required maxLength={1000} value={form.finalDiagnosis} onChange={set('finalDiagnosis')} />
          </Field>
          <Field label="Discharge summary" id="d-sum" error={errs.summary}>
            <textarea id="d-sum" required maxLength={4000} value={form.summary} onChange={set('summary')} />
          </Field>
          <Field label="Advice" id="d-adv"><textarea id="d-adv" maxLength={2000} value={form.advice} onChange={set('advice')} /></Field>
          <Field label="Follow-up date" id="d-fu"><input id="d-fu" type="date" value={form.followUpDate} onChange={set('followUpDate')} /></Field>
          {can('override') && balance > 0 && (
            <>
              <label className="check"><input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Discharge with dues pending (Admin override)</label>
              {override && (
                <Field label="Override reason" id="d-ovr" error={errs['override.reason']} hint="Recorded in the audit log">
                  <input id="d-ovr" required minLength={5} maxLength={500} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
                </Field>
              )}
            </>
          )}
        </div>
        <div className="form-actions"><button className="btn btn-primary" type="submit">Discharge patient</button></div>
      </form>
      <ConfirmDialog
        open={confirming}
        title="Confirm discharge"
        confirmLabel="Confirm discharge"
        busy={discharge.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => discharge.mutate()}
      >
        {a.patient.fullName} will be marked discharged{a.bed ? ` and bed ${a.bed.bedNumber} released` : ''}. Final bill {money(a.bill?.total)}, balance {money(balance)}. This cannot be undone.
      </ConfirmDialog>
    </section>
  );
}
