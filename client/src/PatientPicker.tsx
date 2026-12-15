import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from './api';
import type { Patient } from './types';

// Pick a patient by searching name, UHID or phone; shows the chosen one as a card.
export function PatientPicker({ value, onChange }: { value: Patient | null; onChange: (p: Patient | null) => void }) {
  const [q, setQ] = useState('');
  const results = useQuery({
    queryKey: ['patients', q],
    queryFn: () => api<{ data: Patient[] }>(`/patients${qs({ q })}`),
    enabled: !value && q.trim().length >= 2,
  });
  if (value) {
    return (
      <div className="notice ok" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span><strong>{value.fullName}</strong> <span className="muted">({value.uhid}, {value.phone})</span></span>
        <button type="button" className="btn btn-sm" onClick={() => onChange(null)}>Change patient</button>
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor="patient-search">Patient</label>
      <input id="patient-search" placeholder="Type a name, UHID or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.data && (
        <ul className="table-wrap" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {results.data.data.length === 0 && <li style={{ padding: 10 }} className="muted">No matching patients.</li>}
          {results.data.data.map((p) => (
            <li key={p.id} style={{ borderBottom: '1px solid var(--line-soft)' }}>
              <button type="button" className="btn" style={{ border: 0, width: '100%', justifyContent: 'flex-start' }} onClick={() => onChange(p)}>
                {p.fullName} <span className="muted" style={{ fontWeight: 400 }}>{p.uhid}, {p.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function usePatient(id: string | null) {
  return useQuery({ queryKey: ['patient', id], queryFn: () => api<Patient>(`/patients/${id}`), enabled: !!id });
}
