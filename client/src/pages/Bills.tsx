import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../api';
import { fmtDate, money } from '../format';
import { BillPanel } from '../BillPanel';
import type { Bill } from '../types';
import { Badge, Empty, ErrorBox, Loading, PageHeader } from '../ui';

export function BillsPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const { data, isLoading, error } = useQuery({ queryKey: ['bills', status, q], queryFn: () => api<{ data: Bill[] }>(`/bills${qs({ status, q })}`) });

  return (
    <>
      <PageHeader title="Bills" sub="Payment status report" />
      <div className="filters">
        <div className="field">
          <label htmlFor="b-status">Payment status</label>
          <select id="b-status" value={status} onChange={(e) => set('status', e.target.value)}>
            <option value="">All</option>
            <option value="UNPAID">Unpaid</option>
            <option value="PARTIALLY_PAID">Partially paid</option>
            <option value="PAID">Paid</option>
          </select>
        </div>
        <div className="field grow">
          <label htmlFor="b-q">Search</label>
          <input id="b-q" type="search" placeholder="Bill no., patient name or UHID" value={q} onChange={(e) => set('q', e.target.value)} />
        </div>
      </div>
      <ErrorBox error={error} />
      {isLoading && <Loading />}
      {data && data.data.length === 0 && <Empty>No bills match these filters.</Empty>}
      {data && data.data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Bill</th><th>Patient</th><th>Type</th><th>Created</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {data.data.map((b) => (
                <tr key={b.id}>
                  <td><Link className="code" to={b.admissionId ? `/admissions/${b.admissionId}` : `/bills/${b.id}`}>{b.billNo}</Link></td>
                  <td>{b.patient?.fullName}<div className="muted">{b.patient?.uhid}</div></td>
                  <td>{b.admissionId ? 'Inpatient' : 'Outpatient'}</td>
                  <td>{fmtDate(b.createdAt)}</td>
                  <td className="num">{money(b.total)}</td>
                  <td className="num">{money(b.paid)}</td>
                  <td className="num">{money(b.balance)}</td>
                  <td><Badge status={b.paymentStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// Outpatient bills (no admission) are edited here; inpatient bills live on the admission page.
export function BillDetailPage() {
  const { id } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ['bill', id], queryFn: () => api<Bill>(`/bills/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorBox error={error} />;
  return (
    <>
      <PageHeader
        title={<>Outpatient bill for <Link to={`/patients/${data.patientId}`}>{data.patient?.fullName}</Link></>}
        sub={data.patient?.uhid}
        actions={data.admissionId && <Link className="btn" to={`/admissions/${data.admissionId}`}>Open admission</Link>}
      />
      <BillPanel bill={data} locked={data.admission?.status === 'DISCHARGED'} hasBed={!!data.admission?.bed} />
    </>
  );
}
