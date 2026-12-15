import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useCan } from './auth';
import { fmtDateTime, money, titleCase } from './format';
import type { Bill, ChargeRate } from './types';
import { Badge, ErrorBox, useToast } from './ui';

const CATEGORIES = ['CONSULTATION', 'ROOM', 'PROCEDURE', 'LAB', 'PHARMACY', 'OTHER'];
const MODES: Record<string, string> = { CASH: 'Cash', CARD: 'Card', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', INSURANCE: 'Insurance' };

export function BillPanel({ bill, locked, hasBed, nights }: { bill: Bill; locked: boolean; hasBed: boolean; nights?: number }) {
  const can = useCan();
  const toast = useToast();
  const qc = useQueryClient();
  const editable = can('bill') && !locked;
  const rates = useQuery({ queryKey: ['rates'], queryFn: () => api<ChargeRate[]>('/rates'), enabled: editable });

  const refresh = () => {
    for (const k of ['admission', 'bill', 'bills', 'dashboard', 'admissions', 'patient']) qc.invalidateQueries({ queryKey: [k] });
  };
  const run = useMutation({
    mutationFn: ({ path, method = 'POST', body }: { path: string; method?: string; body?: unknown; ok: string }) =>
      api<Bill>(`/bills/${bill.id}${path}`, { method, body }),
    onSuccess: (_b, v) => { refresh(); toast(v.ok); },
  });

  const [days, setDays] = useState(String(nights ?? 1));
  const [rate, setRate] = useState('');
  const [qty, setQty] = useState('1');
  const [custom, setCustom] = useState({ category: 'OTHER', description: '', unitPrice: '' });
  const [discount, setDiscount] = useState(String(bill.discountPercent));
  const [tax, setTax] = useState(String(bill.taxPercent));
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('CASH');
  const [reference, setReference] = useState('');
  useEffect(() => { setAmount(bill.balance > 0 ? String(bill.balance) : ''); }, [bill.balance]);

  const addItem = (e: FormEvent) => {
    e.preventDefault();
    const body = rate === 'CUSTOM'
      ? { category: custom.category, description: custom.description, quantity: Number(qty), unitPrice: Number(custom.unitPrice) }
      : { rateCode: rate, quantity: Number(qty) };
    run.mutate({ path: '/items', body, ok: 'Charge added' }, { onSuccess: () => { setRate(''); setQty('1'); } });
  };
  const pay = (e: FormEvent) => {
    e.preventDefault();
    run.mutate({ path: '/payments', body: { amount: Number(amount), mode, reference: reference || null }, ok: 'Payment recorded' }, { onSuccess: () => setReference('') });
  };

  return (
    <section className="panel" aria-labelledby={`bill-${bill.id}-h`}>
      <div className="panel-head">
        <h2 id={`bill-${bill.id}-h`}>Bill <span className="muted code" style={{ fontWeight: 500 }}>{bill.billNo}</span></h2>
        <Badge status={bill.paymentStatus} />
      </div>
      <ErrorBox error={run.error} />
      {bill.items.length === 0 ? <p className="empty">No charges yet. Add room charges or a charge from the rate list.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Category</th><th>Description</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th>{editable && <th></th>}</tr></thead>
            <tbody>
              {bill.items.map((i) => (
                <tr key={i.id}>
                  <td>{titleCase(i.category)}</td>
                  <td>{i.description}</td>
                  <td className="num">{i.quantity}</td>
                  <td className="num">{money(i.unitPrice)}</td>
                  <td className="num">{money(i.amount)}</td>
                  {editable && (
                    <td><button className="btn btn-sm btn-danger" aria-label={`Remove ${i.description}`} disabled={run.isPending}
                      onClick={() => run.mutate({ path: `/items/${i.id}`, method: 'DELETE', ok: 'Charge removed' })}>Remove</button></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <dl className="totals">
        <dt>Subtotal</dt><dd>{money(bill.subtotal)}</dd>
        <dt>Discount ({bill.discountPercent}%)</dt><dd>− {money(bill.discount)}</dd>
        <dt>Tax ({bill.taxPercent}%)</dt><dd>{money(bill.tax)}</dd>
        <dt className="grand">Grand total</dt><dd className="grand" data-testid="grand-total">{money(bill.total)}</dd>
        <dt>Amount paid</dt><dd>{money(bill.paid)}</dd>
        <dt>Balance due</dt><dd data-testid="balance" style={{ color: bill.balance > 0 ? 'var(--bad)' : 'var(--ok)' }}>{money(bill.balance)}</dd>
      </dl>

      {editable && (
        <>
          {hasBed && (
            <form className="inline-form" onSubmit={(e) => { e.preventDefault(); run.mutate({ path: '/room-charges', body: { days: Number(days) }, ok: 'Room charges added' }); }}>
              <div className="field"><label htmlFor={`days-${bill.id}`}>Days</label>
                <input id={`days-${bill.id}`} type="number" min={1} max={365} required value={days} onChange={(e) => setDays(e.target.value)} /></div>
              <button className="btn" type="submit" disabled={run.isPending}>Add room charges</button>
            </form>
          )}
          <form className="inline-form" onSubmit={addItem}>
            <div className="field grow"><label htmlFor={`rate-${bill.id}`}>Charge</label>
              <select id={`rate-${bill.id}`} required value={rate} onChange={(e) => setRate(e.target.value)}>
                <option value="">Select a charge</option>
                {rates.data?.map((r) => <option key={r.code} value={r.code}>{`${r.name} (${money(r.unitPrice)})`}</option>)}
                <option value="CUSTOM">Other charge (enter amount)</option>
              </select></div>
            {rate === 'CUSTOM' && (
              <>
                <div className="field"><label htmlFor={`cat-${bill.id}`}>Category</label>
                  <select id={`cat-${bill.id}`} value={custom.category} onChange={(e) => setCustom({ ...custom, category: e.target.value })}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
                  </select></div>
                <div className="field grow"><label htmlFor={`desc-${bill.id}`}>Description</label>
                  <input id={`desc-${bill.id}`} required maxLength={200} value={custom.description} onChange={(e) => setCustom({ ...custom, description: e.target.value })} /></div>
                <div className="field"><label htmlFor={`price-${bill.id}`}>Unit price (₹)</label>
                  <input id={`price-${bill.id}`} type="number" min={0} step="0.01" required value={custom.unitPrice} onChange={(e) => setCustom({ ...custom, unitPrice: e.target.value })} /></div>
              </>
            )}
            <div className="field" style={{ maxWidth: 100 }}><label htmlFor={`qty-${bill.id}`}>Quantity</label>
              <input id={`qty-${bill.id}`} type="number" min={1} max={1000} required value={qty} onChange={(e) => setQty(e.target.value)} /></div>
            <button className="btn" type="submit" disabled={run.isPending}>Add to bill</button>
          </form>
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); run.mutate({ path: '', method: 'PATCH', body: { discountPercent: Number(discount), taxPercent: Number(tax) }, ok: 'Discount and tax updated' }); }}>
            <div className="field" style={{ maxWidth: 130 }}><label htmlFor={`disc-${bill.id}`}>Discount %</label>
              <input id={`disc-${bill.id}`} type="number" min={0} max={100} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>
            <div className="field" style={{ maxWidth: 130 }}><label htmlFor={`tax-${bill.id}`}>Tax %</label>
              <input id={`tax-${bill.id}`} type="number" min={0} max={100} step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} /></div>
            <button className="btn" type="submit" disabled={run.isPending}>Apply</button>
          </form>
        </>
      )}
      {locked && <p className="muted" style={{ marginTop: 12 }}>Charges are locked because the patient has been discharged.</p>}

      <h3 style={{ margin: '20px 0 8px' }}>Payments</h3>
      {bill.payments.length === 0 ? <p className="muted">No payments yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Received</th><th>Mode</th><th>Reference</th><th className="num">Amount</th></tr></thead>
            <tbody>{bill.payments.map((p) => (
              <tr key={p.id}><td>{fmtDateTime(p.paidAt)}</td><td>{MODES[p.mode] ?? p.mode}</td><td>{p.reference}</td><td className="num">{money(p.amount)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {can('bill') && bill.balance > 0 && (
        <form className="inline-form" onSubmit={pay}>
          <div className="field"><label htmlFor={`amt-${bill.id}`}>Amount</label>
            <input id={`amt-${bill.id}`} type="number" min={0.01} max={bill.balance} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="field"><label htmlFor={`mode-${bill.id}`}>Payment mode</label>
            <select id={`mode-${bill.id}`} value={mode} onChange={(e) => setMode(e.target.value)}>
              {Object.entries(MODES).map(([m, label]) => <option key={m} value={m}>{label}</option>)}
            </select></div>
          <div className="field grow"><label htmlFor={`ref-${bill.id}`}>Reference</label>
            <input id={`ref-${bill.id}`} placeholder="Receipt or transaction no." maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} /></div>
          <button className="btn btn-primary" type="submit" disabled={run.isPending}>Record payment</button>
        </form>
      )}
    </section>
  );
}
