import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { DISPUTE_CATEGORIES, DISPUTE_DECISIONS, disputeCategoryLabel } from '@aiot/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, fmtDate } from '../components/ui';
import { jobStatusLabel, ksh } from '../lib/jobs';

interface Row { id: string; category: string; status: string; decision: string | null; createdAt: string; job: { reference: string; title: string; status: string }; openedBy: { fullName: string } }
interface Detail {
  id: string; category: string; description: string; status: string; decision: string | null; decisionNote: string | null; refundAmountMinor: string | null; finalDecision: boolean; appealNote: string | null; jobStatusAtOpen: string; createdAt: string;
  openedBy: { fullName: string; email: string; phone: string };
  job: { id: string; reference: string; title: string; status: string; assignments: { engineer: { user: { fullName: string } } }[]; payments: { id: string; purpose: string; status: string; amountMinor: string }[]; earning: { grossMinor: string; netMinor: string; status: string } | null };
  messages: { id: string; authorRole: string; body: string; internal: boolean; createdAt: string }[]; evidence: { id: string; uploaderRole: string; originalName: string; sizeBytes: number }[]; refunds: { id: string; amountMinor: string; status: string }[];
}
const label = (s: string) => jobStatusLabel(s);

function DisputeDetail({ id, onChange }: { id: string; onChange: () => void }) {
  const { user } = useAuth();
  const [d, setD] = useState<Detail | null>(null); const [error, setError] = useState(''); const [ok, setOk] = useState('');
  const [note, setNote] = useState(''); const [internal, setInternal] = useState(true);
  const [dec, setDec] = useState({ decision: 'DISMISSED', note: '', refundAmount: '' });
  const [rf, setRf] = useState({ paymentId: '', amount: '' });
  const load = useCallback(() => { api.get<Detail>(`/admin/disputes/${id}`).then(setD).catch((e) => setError(e.message)); }, [id]);
  useEffect(() => { setD(null); setOk(''); setError(''); load(); }, [load]);
  const act = async (fn: () => Promise<unknown>, success: string) => { setError(''); setOk(''); try { await fn(); setOk(success); load(); onChange(); } catch (e) { setError((e as Error).message); } };
  if (!d) return <p>{error || 'Loading...'}</p>;
  const decidable = d.status === 'UNDER_REVIEW' || (d.status === 'APPEALED' && user?.role === 'SUPER_ADMIN');
  const paid = d.job.payments.filter((p) => p.status === 'SUCCEEDED');

  return (
    <div className="space-y-5">
      {error && <Alert>{error}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}
      <div><p className="text-sm"><Link className="font-semibold text-electric hover:underline" to={`/admin/jobs/${d.job.id}`}>{d.job.reference}</Link> • {d.job.title} • job is {label(d.job.status).toLowerCase()}</p>
        <h2 className="mt-1 text-xl font-bold">{disputeCategoryLabel(d.category)}</h2><p className="text-sm">Opened by {d.openedBy.fullName} ({d.openedBy.phone}) on {fmtDate(d.createdAt)}, when the job was {label(d.jobStatusAtOpen).toLowerCase()}. Status: <strong>{label(d.status)}</strong>{d.finalDecision ? ' (final)' : ''}</p></div>
      <p className="whitespace-pre-wrap rounded-lg bg-mist p-3 text-sm">{d.description}</p>
      {d.appealNote && <Alert kind="info"><strong>Appeal:</strong> {d.appealNote}</Alert>}
      <p className="text-sm">Engineer: {d.job.assignments[0]?.engineer.user.fullName ?? 'none recorded'}{d.job.earning ? ` • settled ${ksh(d.job.earning.grossMinor)}, engineer ${ksh(d.job.earning.netMinor)} (${label(d.job.earning.status).toLowerCase()})` : ''}</p>

      <div><h3 className="font-bold">Evidence</h3>{d.evidence.length === 0 ? <p className="text-sm">None uploaded.</p> : <ul className="mt-1 divide-y divide-line border-y border-line text-sm">{d.evidence.map((e) => <li key={e.id} className="flex items-center justify-between py-2"><span>{e.originalName} <span className="text-xs text-slate-500">from {e.uploaderRole.toLowerCase()}</span></span><button aria-label={`Open ${e.originalName}`} className="text-electric" onClick={() => api.openFile(`/admin/disputes/${d.id}/evidence/${e.id}/download`).catch((x) => setError(x.message))}><Download size={17} /></button></li>)}</ul>}
        <label className="btn-outline mt-2 inline-flex cursor-pointer !py-1.5">Add evidence<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act(async () => { const form = new FormData(); form.append('file', f); await api.upload(`/admin/disputes/${d.id}/evidence`, form); }, 'Evidence added.'); }} /></label></div>

      <div><h3 className="font-bold">Conversation and notes</h3>
        <ul className="mt-1 space-y-2 text-sm">{d.messages.map((m) => <li key={m.id} className={`rounded-lg p-3 ${m.internal ? 'border border-dashed border-amber-400 bg-amber-50' : 'bg-mist'}`}><strong className="text-navy-900">{m.authorRole.toLowerCase()}{m.internal ? ' (internal note, only admins see this)' : ''}</strong> • {fmtDate(m.createdAt)}<p className="mt-1 whitespace-pre-wrap">{m.body}</p></li>)}</ul>
        <div className="mt-2 space-y-2"><textarea aria-label="Note or message" rows={2} className="input" value={note} onChange={(e) => setNote(e.target.value)} /><div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-electric" checked={internal} onChange={(e) => setInternal(e.target.checked)} />Internal note (hidden from customer and engineer)</label>
          <button className="btn-outline !py-1.5" disabled={note.trim().length < 2} onClick={() => act(async () => { await api.post(`/admin/disputes/${d.id}/notes`, { body: note, internal }); setNote(''); }, internal ? 'Note saved.' : 'Message sent to the parties.')}>Add</button></div></div></div>

      {d.status === 'OPEN' && <button className="btn-primary !py-2" onClick={() => act(() => api.post(`/admin/disputes/${d.id}/review`), 'Dispute taken into review.')}>Start review</button>}
      {decidable && (
        <div className="space-y-3 rounded-lg border border-line p-4"><h3 className="font-bold">{d.status === 'APPEALED' ? 'Decide the appeal (final)' : 'Decision'}</h3>
          <select aria-label="Decision" className="input" value={dec.decision} onChange={(e) => setDec({ ...dec, decision: e.target.value })}>{DISPUTE_DECISIONS.map((x) => <option key={x} value={x}>{({ DISMISSED: 'Dismiss: the work stands', REWORK: 'Send back to the engineer for rework', REFUND_FULL: 'Refund everything paid', REFUND_PARTIAL: 'Partial refund' } as Record<string, string>)[x]}</option>)}</select>
          {dec.decision === 'REFUND_PARTIAL' && <input aria-label="Refund amount in whole KSh" placeholder="Refund amount (KSh)" inputMode="numeric" className="input" value={dec.refundAmount} onChange={(e) => setDec({ ...dec, refundAmount: e.target.value.replace(/\D/g, '') })} />}
          <textarea aria-label="Reasons for the decision" placeholder="Explain the decision. The customer will be told." rows={3} className="input" value={dec.note} onChange={(e) => setDec({ ...dec, note: e.target.value })} />
          <button className="btn-primary !py-2" disabled={dec.note.trim().length < 10 || (dec.decision === 'REFUND_PARTIAL' && !dec.refundAmount)} onClick={() => confirm('Record this decision? The job will move accordingly.') && act(() => api.post(`/admin/disputes/${d.id}/decide`, { decision: dec.decision, note: dec.note, refundAmount: dec.decision === 'REFUND_PARTIAL' ? dec.refundAmount : undefined }), 'Decision recorded.')}>Record decision</button>
        </div>)}
      {d.decision && <div className="rounded-lg bg-mist p-3 text-sm"><strong className="text-navy-900">Decision: {label(d.decision)}</strong>{d.refundAmountMinor ? ` • up to ${ksh(d.refundAmountMinor)}` : ''}<p className="mt-1">{d.decisionNote}</p></div>}

      {d.decision?.startsWith('REFUND') && d.job.status === 'REFUND_PENDING' && (
        <div className="space-y-2 rounded-lg border border-line p-4"><h3 className="font-bold">Request the refund</h3><p className="text-sm">A Super Admin approves it in Finance, then it is sent to M-Pesa.</p>
          {d.refunds.length > 0 && <ul className="text-sm">{d.refunds.map((r) => <li key={r.id}>{ksh(r.amountMinor)}: {label(r.status)}</li>)}</ul>}
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]"><select aria-label="Payment" className="input" value={rf.paymentId} onChange={(e) => setRf({ ...rf, paymentId: e.target.value })}><option value="">Choose payment</option>{paid.map((p) => <option key={p.id} value={p.id}>{label(p.purpose)} {ksh(p.amountMinor)}</option>)}</select>
            <input aria-label="Amount in whole KSh" placeholder="KSh" inputMode="numeric" className="input" value={rf.amount} onChange={(e) => setRf({ ...rf, amount: e.target.value.replace(/\D/g, '') })} />
            <button className="btn-primary !py-2" disabled={!rf.paymentId || !rf.amount} onClick={() => act(() => api.post('/admin/refunds', { jobId: d.job.id, paymentId: rf.paymentId, amount: rf.amount, reason: `Dispute: ${d.decisionNote ?? ''}`.slice(0, 900), disputeId: d.id }), 'Refund requested.')}>Request</button></div></div>)}
    </div>
  );
}

function Reviews() {
  const [rows, setRows] = useState<any[]>([]); const [error, setError] = useState('');
  const load = useCallback(() => { api.get<any[]>('/admin/reviews').then(setRows).catch((e) => setError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  const mod = async (id: string, action: 'HIDE' | 'RESTORE') => { const note = prompt(action === 'HIDE' ? 'Why is this review being hidden?' : 'Why is it being restored?'); if (!note) return; try { await api.post(`/admin/reviews/${id}/moderate`, { action, note }); load(); } catch (e) { setError((e as Error).message); } };
  return (
    <div className="space-y-3">{error && <Alert>{error}</Alert>}
      <p className="text-sm">Reviews reported by engineers or hidden by an administrator. A review can be hidden or restored but never edited.</p>
      {rows.length === 0 ? <p className="rounded-xl2 border border-line bg-white p-6 text-sm">No reported or hidden reviews.</p> : rows.map((r) => (
        <article key={r.id} className="rounded-xl2 border border-line bg-white p-4 text-sm">
          <p><strong className="text-navy-900">{r.engineer.user.fullName}</strong> reviewed by {r.client.fullName} on {r.job.reference} • overall {r.overall}/5 • <strong>{label(r.status)}</strong></p>
          <p className="mt-1">Technical {r.technical}, professionalism {r.professionalism}, punctuality {r.punctuality}, communication {r.communication}</p>
          {r.comment && <p className="mt-1 italic">“{r.comment}”</p>}{r.reportReason && <p className="mt-1">Engineer's report: {r.reportReason}</p>}{r.moderationNote && <p className="mt-1">Moderation note: {r.moderationNote}</p>}
          <div className="mt-2 flex gap-2">{r.status !== 'HIDDEN' && <button className="btn-outline !py-1.5 !text-red-700" onClick={() => mod(r.id, 'HIDE')}>Hide</button>}{r.status !== 'VISIBLE' && <button className="btn-outline !py-1.5" onClick={() => mod(r.id, 'RESTORE')}>Restore</button>}</div>
        </article>))}
    </div>
  );
}

export default function AdminDisputes() {
  const [tab, setTab] = useState<'disputes' | 'reviews'>('disputes');
  const [status, setStatus] = useState(''); const [category, setCategory] = useState('');
  const [rows, setRows] = useState<Row[]>([]); const [sel, setSel] = useState<string | null>(null); const [error, setError] = useState('');
  const load = useCallback(() => { api.get<{ items: Row[] }>(`/admin/disputes?${new URLSearchParams({ ...(status ? { status } : {}), ...(category ? { category } : {}) })}`).then((r) => setRows(r.items)).catch((e) => setError(e.message)); }, [status, category]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="bg-mist py-8"><div className="container-x space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="text-3xl font-extrabold">Disputes and reviews</h1>
        <div className="flex gap-2" role="tablist">{(['disputes', 'reviews'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === t ? 'bg-navy-900 text-white' : 'border border-line bg-white text-navy-900'}`}>{t === 'disputes' ? 'Disputes' : 'Reported reviews'}</button>)}</div></div>
      {tab === 'reviews' ? <Reviews /> : (<>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><select aria-label="Status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'APPEALED', 'CLOSED'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <select aria-label="Category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{DISPUTE_CATEGORIES.map((c) => <option key={c} value={c}>{disputeCategoryLabel(c)}</option>)}</select></div>
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
          <ul className="divide-y divide-line overflow-hidden rounded-xl2 border border-line bg-white">{rows.length === 0 && <li className="p-6 text-center text-sm">No disputes.</li>}
            {rows.map((r) => <li key={r.id}><button onClick={() => setSel(r.id)} className={`block w-full p-4 text-left hover:bg-mist ${sel === r.id ? 'bg-electric-100' : ''}`}><p className="font-semibold text-navy-900">{r.job.reference} • {disputeCategoryLabel(r.category)}</p><p className="text-sm">{r.openedBy.fullName} • {fmtDate(r.createdAt)} • <strong>{label(r.status)}</strong>{r.decision ? ` (${label(r.decision)})` : ''}</p></button></li>)}</ul>
          <section className="rounded-xl2 border border-line bg-white p-6">{sel ? <DisputeDetail id={sel} onChange={load} /> : <p>Select a dispute to investigate it.</p>}</section>
        </div></>)}
    </div></div>
  );
}
