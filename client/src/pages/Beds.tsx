import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useCan } from '../auth';
import { money, titleCase } from '../format';
import type { Bed, BedStatus } from '../types';
import { Badge, Empty, ErrorBox, Loading, PageHeader, useToast } from '../ui';

const STATUSES: BedStatus[] = ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE'];

export function BedsPage() {
  const can = useCan();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('status') ?? '') as BedStatus | '';
  const { data, isLoading, error } = useQuery({ queryKey: ['beds', 'all'], queryFn: () => api<Bed[]>('/beds') });
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: BedStatus }) => api<Bed>(`/beds/${id}/status`, { method: 'PATCH', body: { status } }),
    onSuccess: (b) => { qc.invalidateQueries({ queryKey: ['beds'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); toast(`Bed ${b.bedNumber} marked ${b.status.toLowerCase()}`); },
  });

  const counts = Object.fromEntries(STATUSES.map((s) => [s, data?.filter((b) => b.status === s).length ?? 0]));
  const wards = new Map<number, Bed[]>();
  for (const b of data ?? []) if (!filter || b.status === filter) wards.set(b.wardId, [...(wards.get(b.wardId) ?? []), b]);

  return (
    <>
      <PageHeader title="Beds" sub="Ward board. Occupied beds are released by discharging or moving the patient." />
      <div className="filters" role="group" aria-label="Filter beds by status">
        <button className="btn btn-sm" aria-pressed={!filter} onClick={() => setParams({})}>All ({data?.length ?? 0})</button>
        {STATUSES.map((s) => (
          <button key={s} className="btn btn-sm" aria-pressed={filter === s} onClick={() => setParams({ status: s })}>
            {titleCase(s)} ({counts[s]})
          </button>
        ))}
      </div>
      <ErrorBox error={error ?? setStatus.error} />
      {isLoading && <Loading />}
      {data && wards.size === 0 && <Empty>No beds with this status.</Empty>}
      {[...wards.values()].map((beds) => {
        const ward = beds[0].ward;
        return (
          <section key={ward.id} className="ward" aria-labelledby={`ward-${ward.id}`}>
            <div className="ward-head">
              <h2 id={`ward-${ward.id}`}>{ward.name}</h2>
              <span className="muted">{titleCase(ward.type)}, {money(ward.dailyRate)} per day</span>
            </div>
            <ul className="beds">
              {beds.map((b) => {
                const occupant = b.admissions[0];
                return (
                  <li key={b.id} className={`bed ${b.status}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span className="bed-no">{b.bedNumber}</span>
                      <Badge status={b.status} />
                    </div>
                    {occupant && <Link to={`/admissions/${occupant.id}`}>{occupant.patient.fullName}</Link>}
                    {b.status !== 'OCCUPIED' && can('bedStatus') && (
                      <select aria-label={`Set status of bed ${b.bedNumber}`} value={b.status} disabled={setStatus.isPending}
                        onChange={(e) => setStatus.mutate({ id: b.id, status: e.target.value as BedStatus })}>
                        <option value="AVAILABLE">Available</option>
                        <option value="CLEANING">Cleaning</option>
                        <option value="MAINTENANCE">Maintenance</option>
                      </select>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
