import { useCallback, useEffect, useState } from 'react';
import { PAYMENT_STATUSES } from '@aiot/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, fmtDate } from '../components/ui';
import { jobStatusLabel, ksh } from '../lib/jobs';

type Tab = 'overview' | 'payments' | 'refunds' | 'payouts' | 'settings';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['payments', 'Payments'], ['refunds', 'Refunds'], ['payouts', 'Payouts'], ['settings', 'Settings']];

interface Summary { ledger: Record<string, string>; payments: { status: string; count: number; totalMinor: string }[]; refundedMinor: string; engineerOwedMinor: string; paymentsNeedingAttention: number; settings: { depositBps: number; defaultCommissionBps: number }; provider: string }

export default function AdminFinance() {
  const { user } = useAuth();
  const isSuper = user?.role === 'SUPER_ADMIN';
  const [tab, setTab] = useState<Tab>('overview');
  const [error, setError] = useState(''); const [ok, setOk] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const loadSummary = useCallback(() => { api.get<Summary>('/admin/finance/summary').then(setSummary).catch((e) => setError(e.message)); }, []);
  useEffect(() => { loadSummary(); }, [loadSummary]);
  const act = async (fn: () => Promise<unknown>, success: string, after?: () => void) => { setError(''); setOk(''); try { await fn(); setOk(success); loadSummary(); after?.(); } catch (e) { setError((e as Error).message); } };
  const sandbox = summary?.provider === 'sandbox';

  return (
    <div className="bg-mist py-10">
      <div className="container-x space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="text-3xl font-extrabold">Finance</h1>
          {summary && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${sandbox ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>{sandbox ? 'SANDBOX SIMULATOR: no real money moves' : 'Live: Safaricom Daraja'}</span>}</div>
        <div className="flex flex-wrap gap-2" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-navy-900 text-white' : 'border border-line bg-white text-navy-900'}`}>{l}</button>)}</div>
        {error && <Alert>{error}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}
        {tab === 'overview' && summary && <Overview s={summary} act={act} />}
        {tab === 'payments' && <Payments act={act} />}
        {tab === 'refunds' && <Refunds act={act} sandbox={sandbox} isSuper={isSuper} />}
        {tab === 'payouts' && <Payouts act={act} sandbox={sandbox} isSuper={isSuper} />}
        {tab === 'settings' && <Settings act={act} isSuper={isSuper} summary={summary} />}
      </div>
    </div>
  );
}
type Act = (fn: () => Promise<unknown>, success: string, after?: () => void) => Promise<void>;

function Overview({ s, act }: { s: Summary; act: Act }) {
  const L = s.ledger;
  const cards: [string, string, string][] = [
    ['A-IOT revenue (commission)', L.AIOT_REVENUE, 'Recognised when a job is paid in full'],
    ['Owed to engineers', L.ENGINEER_PAYABLE, 'Earned, not yet paid out'],
    ['Customer money held for open jobs', L.CUSTOMER_FUNDS, 'Deposits and payments for jobs not yet settled'],
    ['With the payment provider', L.PROVIDER_CLEARING, 'Should match your provider account balance'],
    ['Refunded to customers', s.refundedMinor, 'Completed refunds'],
  ];
  return (
    <div className="space-y-5">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cards.map(([t, v, h]) => <div key={t} className="rounded-xl2 border border-line bg-white p-4"><dt className="text-sm">{t}</dt><dd className="font-display text-2xl font-bold text-navy-900">{ksh(v)}</dd><p className="mt-1 text-xs text-slate-500">{h}</p></div>)}</dl>
      {s.paymentsNeedingAttention > 0 && <Alert>{s.paymentsNeedingAttention} payment{s.paymentsNeedingAttention === 1 ? '' : 's'} need attention (amount mismatch or paid for a job that was no longer waiting). Open the Payments tab.</Alert>}
      <div className="rounded-xl2 border border-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">Payments by status</h2>
          <button className="btn-outline !py-2" onClick={() => act(async () => { await api.post('/admin/payments/reconcile'); }, 'Checked unresolved payments with the provider.')}>Reconcile with provider</button></div>
        <ul className="mt-3 divide-y divide-line text-sm">{s.payments.length === 0 && <li className="py-2">No payments yet.</li>}{s.payments.map((p) => <li key={p.status} className="flex justify-between py-2"><span>{jobStatusLabel(p.status)}</span><span>{p.count} • {ksh(p.totalMinor)}</span></li>)}</ul>
      </div>
      <p className="text-xs text-slate-500">These figures come from A-IOT's internal ledger for accounting and reconciliation. The ledger records money; it is not itself a payment service. Settlement happens through the authorised payment provider.</p>
    </div>
  );
}

function Payments({ act }: { act: Act }) {
  const [status, setStatus] = useState(''); const [rows, setRows] = useState<any[]>([]); const [error, setError] = useState('');
  const load = useCallback(() => { api.get<{ items: any[] }>(`/admin/payments${status ? `?status=${status}` : ''}`).then((r) => setRows(r.items)).catch((e) => setError(e.message)); }, [status]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3"><select aria-label="Status" className="input !w-52" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{jobStatusLabel(s)}</option>)}</select>
        <button className="btn-outline !py-2" onClick={() => act(() => api.post('/admin/payments/reconcile'), 'Reconciled.', load)}>Reconcile now</button></div>
      {error && <Alert>{error}</Alert>}
      <div className="overflow-x-auto rounded-xl2 border border-line bg-white"><table className="w-full min-w-[720px] text-left text-sm"><thead className="border-b border-line text-navy-900"><tr><th className="p-3">Job</th><th className="p-3">Type</th><th className="p-3 text-right">Amount</th><th className="p-3">Status</th><th className="p-3">Receipt</th><th className="p-3">When</th></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center">No payments.</td></tr>}
          {rows.map((p) => <tr key={p.id} className="border-b border-line last:border-0"><td className="p-3 font-semibold">{p.job.reference}</td><td className="p-3">{jobStatusLabel(p.purpose)}</td><td className="p-3 text-right">{ksh(p.amountMinor)}</td>
            <td className="p-3">{jobStatusLabel(p.status)}{p.reconciliation === 'MISMATCH' && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-800">Mismatch</span>}{p.needsAttention && <div className="text-xs text-red-800">{p.needsAttention}</div>}</td>
            <td className="p-3">{p.receiptNumber ?? ''}</td><td className="p-3">{fmtDate(p.createdAt)}</td></tr>)}</tbody></table></div>
    </div>
  );
}

function Refunds({ act, sandbox, isSuper }: { act: Act; sandbox: boolean; isSuper: boolean }) {
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(() => { api.get<any[]>('/admin/refunds').then(setRows).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);
  const confirm = (id: string) => { const ref = prompt('M-Pesa reference from the provider statement'); if (!ref) return; const note = prompt('Why are you confirming manually?'); if (!note) return; void act(() => api.post(`/admin/refunds/${id}/confirm`, { providerReference: ref, note }), 'Refund confirmed.', load); };
  return (
    <div className="space-y-3">
      <p className="text-sm">Put a job into "refund pending" from its page, then request the refund there. A refund is approved by a different person, sent to M-Pesa, and only marked complete when M-Pesa confirms.</p>
      {rows.length === 0 ? <p className="rounded-xl2 border border-line bg-white p-6 text-sm">No refunds yet.</p> : rows.map((r) => (
        <article key={r.id} className="rounded-xl2 border border-line bg-white p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><p><strong className="text-navy-900">{r.job.reference}</strong> • {ksh(r.amountMinor)} • {jobStatusLabel(r.status)}</p><p>{fmtDate(r.createdAt)}</p></div>
          <p className="mt-1">{r.reason}{r.decisionNote ? ` (decision: ${r.decisionNote})` : ''}{r.failureReason ? ` • failed: ${r.failureReason}` : ''}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {r.status === 'REQUESTED' && <><button className="btn-primary !py-1.5" disabled={!isSuper} title={isSuper ? '' : 'Super Admin approval required'} onClick={() => act(() => api.post(`/admin/refunds/${r.id}/approve`), 'Approved and sent to the provider.', load)}>Approve</button><button className="btn-outline !py-1.5" disabled={!isSuper} onClick={() => act(() => api.post(`/admin/refunds/${r.id}/reject`, {}), 'Rejected.', load)}>Reject</button></>}
            {r.status === 'APPROVED' && <button className="btn-primary !py-1.5" onClick={() => act(() => api.post(`/admin/refunds/${r.id}/process`), 'Sent to the provider.', load)}>Send to provider</button>}
            {r.status === 'PROCESSING' && <>{isSuper && <button className="btn-outline !py-1.5" onClick={() => confirm(r.id)}>Confirm manually</button>}{sandbox && isSuper && <button className="btn-outline !py-1.5" onClick={() => act(() => api.post('/payments/sandbox/simulate', { kind: 'refund', id: r.id, outcome: 'success' }), 'Simulated provider success.', load)}>Simulate provider success</button>}</>}
          </div>
        </article>
      ))}
    </div>
  );
}

function Payouts({ act, sandbox, isSuper }: { act: Act; sandbox: boolean; isSuper: boolean }) {
  const [owed, setOwed] = useState<any[]>([]); const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(() => { api.get<any[]>('/admin/payouts/owed').then(setOwed).catch(() => undefined); api.get<any[]>('/admin/payouts').then(setRows).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);
  const confirm = (id: string) => { const ref = prompt('M-Pesa reference from the provider statement'); if (!ref) return; const note = prompt('Why are you confirming manually?'); if (!note) return; void act(() => api.post(`/admin/payouts/${id}/confirm`, { providerReference: ref, note }), 'Payout confirmed.', load); };
  return (
    <div className="space-y-6">
      
<section>
  <h2 className="text-lg font-bold">Owed to engineers</h2>
  {owed.length === 0 ? (
    <p className="mt-2 rounded-xl2 border border-line bg-white p-5 text-sm">
      Nothing is waiting for payout.
    </p>
  ) : (
    <ul className="mt-2 divide-y divide-line rounded-xl2 border border-line bg-white text-sm">
      {owed.map((o) => (
        <li
          key={o.engineerId}
          className="flex flex-wrap items-center justify-between gap-3 p-4"
        >
          <span>
            <strong className="text-navy-900">{o.fullName}</strong>
            {' • '}
            {o.jobs} job{o.jobs === 1 ? '' : 's'}
            {' • '}
            {ksh(o.owedMinor)}
          </span>

          <button
            className="btn-primary !py-1.5"
            onClick={() => {
              const confirmed = window.confirm(
                `Create a payout for ${o.fullName} worth ${ksh(o.owedMinor)}? You can approve it and proceed with payment.`
              );

              if (!confirmed) return;

              void act(
                () => api.post('/admin/payouts', { engineerId: o.engineerId }),
                'Payout created and is awaiting your approval.',
                load
              );
            }}
          >
            Payout
          </button>
        </li>
      ))}
    </ul>
  )}
</section>

      <section><h2 className="text-lg font-bold">Payouts</h2>
        <div className="mt-2 space-y-3">{rows.length === 0 && <p className="rounded-xl2 border border-line bg-white p-5 text-sm">No payouts yet.</p>}
          {rows.map((p) => (
            <article key={p.id} className="rounded-xl2 border border-line bg-white p-4 text-sm">
              <p><strong className="text-navy-900">{p.engineer.user.fullName}</strong> • {ksh(p.amountMinor)} • {p._count.earnings} job{p._count.earnings === 1 ? '' : 's'} • <strong>{jobStatusLabel(p.status)}</strong>{p.receiptNumber ? ` (${p.receiptNumber})` : ''}{p.failureReason ? ` • ${p.failureReason}` : ''}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {p.status === 'PENDING_APPROVAL' && <button className="btn-primary !py-1.5" onClick={() => act(() => api.post(`/admin/payouts/${p.id}/approve`), 'Payout approved.', load)}>Approve</button>}
                {p.status === 'APPROVED' && <button className="btn-primary !py-1.5" onClick={() => act(() => api.post(`/admin/payouts/${p.id}/process`), 'Sent to the provider.', load)}>Send to provider</button>}
                {['PENDING_APPROVAL', 'APPROVED'].includes(p.status) && <button className="btn-outline !py-1.5" onClick={() => act(() => api.post(`/admin/payouts/${p.id}/cancel`, {}), 'Cancelled; earnings are owed again.', load)}>Cancel</button>}
                {p.status === 'PROCESSING' && isSuper && <button className="btn-outline !py-1.5" onClick={() => confirm(p.id)}>Confirm manually</button>}
                {p.status === 'PROCESSING' && sandbox && isSuper && <button className="btn-outline !py-1.5" onClick={() => act(() => api.post('/payments/sandbox/simulate', { kind: 'payout', id: p.id, outcome: 'success' }), 'Simulated provider success.', load)}>Simulate provider success</button>}
              </div>
            </article>))}</div></section>
    </div>
  );
}

function Settings({ act, isSuper, summary }: { act: Act; isSuper: boolean; summary: Summary | null }) {
  const [rules, setRules] = useState<{ defaultBps: number; categories: { slug: string; name: string; commissionBps: number | null }[] } | null>(null);
  const [dep, setDep] = useState(''); const [com, setCom] = useState(''); const [hrs, setHrs] = useState(''); const [min, setMin] = useState('');
  const [catPct, setCatPct] = useState<Record<string, string>>({});
  const load = useCallback(() => { api.get<typeof rules>('/admin/finance/commission-rules').then(setRules).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (summary) { setDep(String(summary.settings.depositBps / 100)); setCom(String(summary.settings.defaultCommissionBps / 100)); } }, [summary]);
  return (
    <div className="space-y-6">
      {!isSuper && <Alert kind="info">Only a Super Admin can change these settings.</Alert>}
      <section className="rounded-xl2 border border-line bg-white p-5">
        <h2 className="text-lg font-bold">Payment settings</h2>
        <p className="mt-1 text-sm">Changes apply to future quotations and settlements. Quotations already issued keep their deposit; settled jobs keep their commission.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <div><label className="label" htmlFor="dep">Deposit (%)</label><input id="dep" className="input" value={dep} onChange={(e) => setDep(e.target.value)} /></div>
          <div><label className="label" htmlFor="com">Default commission (%)</label><input id="com" className="input" value={com} onChange={(e) => setCom(e.target.value)} /></div>
          <div><label className="label" htmlFor="hrs">Engineer response (hours)</label><input id="hrs" className="input" placeholder="unchanged" value={hrs} onChange={(e) => setHrs(e.target.value)} /></div>
          <div><label className="label" htmlFor="min">Minimum job value (KSh)</label><input id="min" className="input" placeholder="unchanged" value={min} onChange={(e) => setMin(e.target.value)} /></div>
        </div>
        <button className="btn-primary mt-4" disabled={!isSuper} onClick={() => act(() => api.put('/admin/finance/settings', { depositPercent: dep || undefined, defaultCommissionPercent: com || undefined, assignmentResponseHours: hrs || undefined, minimumJobValue: min || undefined }), 'Settings saved.')}>Save settings</button>
      </section>
      <section className="rounded-xl2 border border-line bg-white p-5">
        <h2 className="text-lg font-bold">Commission by service category</h2>
        <p className="mt-1 text-sm">Leave a category without a rule to use the default ({rules ? rules.defaultBps / 100 : ''}%).</p>
        <ul className="mt-3 divide-y divide-line text-sm">{rules?.categories.map((c) => (
          <li key={c.slug} className="flex flex-wrap items-center justify-between gap-3 py-2"><span>{c.name}: <strong className="text-navy-900">{c.commissionBps === null ? 'default' : `${c.commissionBps / 100}%`}</strong></span>
            <span className="flex gap-2"><input aria-label={`Commission % for ${c.name}`} className="input !w-24 !py-1.5" placeholder="%" value={catPct[c.slug] ?? ''} onChange={(e) => setCatPct({ ...catPct, [c.slug]: e.target.value })} />
              <button className="btn-outline !py-1.5" disabled={!isSuper || !catPct[c.slug]} onClick={() => act(() => api.put('/admin/finance/commission-rules', { categorySlug: c.slug, commissionPercent: catPct[c.slug] }), 'Rule saved.', load)}>Set</button></span></li>))}</ul>
      </section>
    </div>
  );
}
