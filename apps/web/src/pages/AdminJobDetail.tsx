import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { QUOTE_ITEM_KINDS, computeQuote, formatKsh, kshToMinor, nextStatuses, JobStatus } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';
import { Quotation, QuoteTable, jobStatusLabel, ksh, statusTone } from '../lib/jobs';

interface Detail {
  id: string; reference: string; title: string; description: string; status: JobStatus; severity: string; isUrgent: boolean; equipmentType: string; equipmentBrand: string | null; equipmentModel: string | null;
  county: string; subCounty: string; estate: string; buildingName: string | null; physicalAddress: string; contactName: string; contactPhone: string; preferredDate: string | null; preferredTime: string | null;
  client: { fullName: string; email: string; phone: string; clientProfile: { accountType: string; corporateAccount: { companyName: string } | null } | null };
  subcategory: { name: string; category: { name: string } };
  history: { id: string; toStatus: string; actorRole: string; note: string | null; createdAt: string }[];
  attachments: { id: string; originalName: string; sizeBytes: number; scanStatus: string }[];
  quotations: Quotation[];
  payments: { id: string; purpose: string; status: string; amountMinor: string; receiptNumber: string | null; reconciliation: string; createdAt: string }[];
  refunds: { id: string; amountMinor: string; status: string; reason: string }[];
  completion: { workSummary: string; diagnosis: string; workPerformed: string; materialsUsed: string | null; notes: string | null } | null;
  earning: { grossMinor: string; commissionBps: number; commissionMinor: string; netMinor: string; status: string } | null;
  assignments: { id: string; status: string; assignedAt: string; respondBy: string; rejectionReason: string | null; engineer: { user: { fullName: string; phone: string } } }[];
}
interface Candidate { engineerId: string; fullName: string; county: string; subCounty: string; yearsExperience: number; score: number; reasons: string[]; activeJobs: number; previouslyDeclined: boolean }
interface Line { kind: string; description: string; quantity: string; unitPrice: string }
const blank: Line = { kind: 'LABOUR', description: '', quantity: '1', unitPrice: '' };


const MANUAL: { to: JobStatus; label: string; done: string; danger?: boolean; confirm?: string }[] = [
  { to: 'UNDER_ASSESSMENT', label: 'Start assessment', done: 'Assessment started.' },
  { to: 'AWAITING_QUOTATION', label: 'Ready for quotation', done: 'Ready for a quotation.' },
  { to: 'IN_PROGRESS', label: 'Return to work (dispute resolved)', done: 'Job returned to the engineer.' },
  { to: 'REFUND_PENDING', label: 'Cancel and refund', done: 'Job is now refund pending. Request the refund below.', danger: true, confirm: 'Move this job to "refund pending"? The customer will be refunded.' },
  { to: 'CLOSED', label: 'Close job', done: 'Job closed.' },
  { to: 'CANCELLED', label: 'Cancel job', done: 'Job cancelled.', danger: true, confirm: 'Cancel this job?' },
];

export default function AdminJobDetail() {
  const { id } = useParams();
  const [job, setJob] = useState<Detail | null>(null);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [error, setError] = useState(''); const [ok, setOk] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...blank }]);
  const [tax, setTax] = useState('0'); const [discount, setDiscount] = useState(''); const [validDays, setValidDays] = useState('7'); const [qNotes, setQNotes] = useState('');
  const [reply, setReply] = useState<Record<string, string>>({});
  const [cancelReason, setCancelReason] = useState<Record<string, string>>({});
  const [rf, setRf] = useState({ paymentId: '', amount: '', reason: '' });

  const load = useCallback(async () => {
    try {
      const d = await api.get<Detail>(`/admin/jobs/${id}`); setJob(d);
      setCands(d.status === 'AWAITING_ENGINEER_ASSIGNMENT' ? await api.get<Candidate[]>(`/admin/jobs/${id}/candidates`) : []);
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setError(''); setOk('');
    try { await fn(); setOk(success); setNote(''); await load(); } catch (e) { setError((e as Error).message); }
  };

  const preview = useMemo(() => {
    try {
      const t = computeQuote(lines.map((l) => ({ kind: l.kind as never, description: l.description, quantity: Number(l.quantity), unitPriceMinor: kshToMinor(l.unitPrice || '0') })),
        { discountMinor: discount ? kshToMinor(discount) : 0n, taxBps: Math.round(Number(tax || 0) * 100), depositBps: 0 });
      return { ok: true as const, subtotal: formatKsh(t.subtotalMinor), tax: formatKsh(t.taxMinor), rounding: formatKsh(t.roundingMinor), total: formatKsh(t.totalMinor) };
    } catch (e) { return { ok: false as const, message: (e as Error).message }; }
  }, [lines, tax, discount]);

  if (!job) return <div className="container-x py-16">{error ? <Alert>{error}</Alert> : 'Loading...'}</div>;
  const setLine = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, n) => (n === i ? { ...l, [k]: v } : l)));
  const liveAssignment = job.assignments.find((a) => ['PENDING', 'ACCEPTED'].includes(a.status));

  return (
    <div className="bg-mist py-10">
      <div className="container-x max-w-5xl space-y-6">
        <Link to="/admin/jobs" className="text-sm font-semibold text-electric hover:underline">All jobs</Link>
        {error && <Alert>{error}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}

        <header className="rounded-xl2 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-sm">{job.reference} • {job.subcategory.category.name}: {job.subcategory.name}</p><h1 className="mt-1 text-3xl font-extrabold">{job.title}</h1></div>
            <span className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${statusTone(job.status)}`}>{jobStatusLabel(job.status)}</span>
          </div>
          <div className="mt-5 space-y-3 border-t border-line pt-4">
            <label className="label" htmlFor="note">Note (recorded in the job history)</label>
            <input id="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {MANUAL.filter((m) => nextStatuses(job.status, 'ADMIN').includes(m.to)).map((m) => (
                <button key={m.to} className={m.danger ? 'btn-outline !py-2 !text-red-700' : 'btn-primary !py-2'} onClick={() => (!m.confirm || confirm(m.confirm)) && act(() => api.post(`/admin/jobs/${job.id}/transition`, { to: m.to, note: note || undefined }), m.done)}>{m.label}</button>
              ))}
              {job.status === 'AWAITING_DEPOSIT' && <p className="text-sm">Waiting for the client's deposit. An engineer can be assigned only after the payment provider confirms it.</p>}
            </div>
          </div>
        </header>

        {job.status === 'AWAITING_QUOTATION' && (
          <section className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Prepare quotation</h2>
            <div className="mt-4 space-y-3">
              {lines.map((l, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_5rem_8rem_auto]">
                  <select aria-label="Type" className="input" value={l.kind} onChange={(e) => setLine(i, 'kind', e.target.value)}>{QUOTE_ITEM_KINDS.map((k) => <option key={k} value={k}>{k[0] + k.slice(1).toLowerCase()}</option>)}</select>
                  <input aria-label="Description" placeholder="Description" className="input" value={l.description} onChange={(e) => setLine(i, 'description', e.target.value)} />
                  <input aria-label="Quantity" type="number" min={1} className="input" value={l.quantity} onChange={(e) => setLine(i, 'quantity', e.target.value)} />
                  <input aria-label="Unit price in KSh" placeholder="Unit price" inputMode="decimal" className="input" value={l.unitPrice} onChange={(e) => setLine(i, 'unitPrice', e.target.value)} />
                  <button type="button" className="text-sm font-semibold text-red-700" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}>Remove</button>
                </div>
              ))}
              <button type="button" className="btn-outline !py-2" onClick={() => setLines([...lines, { ...blank }])}>Add line</button>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-4">
              <div><label className="label" htmlFor="disc">Discount (KSh)</label><input id="disc" inputMode="decimal" className="input" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>
              <div><label className="label" htmlFor="tax">Tax (%)</label><input id="tax" inputMode="decimal" className="input" value={tax} onChange={(e) => setTax(e.target.value)} /></div>
              <div><label className="label" htmlFor="vd">Valid for (days)</label><input id="vd" type="number" min={1} max={30} className="input" value={validDays} onChange={(e) => setValidDays(e.target.value)} /></div>
              <div className="sm:col-span-4"><label className="label" htmlFor="qn">Notes for the client (optional)</label><input id="qn" className="input" value={qNotes} onChange={(e) => setQNotes(e.target.value)} /></div>
            </div>
            <p className="mt-4 text-sm">{preview.ok ? <>Subtotal {preview.subtotal} • Tax {preview.tax} • Rounding {preview.rounding} • <strong className="text-navy-900">Total {preview.total}</strong>. The deposit is calculated from the configured deposit percentage when you issue.</> : <span className="text-red-700">{preview.message}</span>}</p>
            <button className="btn-primary mt-4" disabled={!preview.ok} onClick={() => act(() => api.post(`/admin/jobs/${job.id}/quotations`, { items: lines.map((l) => ({ kind: l.kind, description: l.description, quantity: Number(l.quantity), unitPrice: l.unitPrice })), discount: discount || undefined, taxPercent: Number(tax || 0), validDays: Number(validDays), notes: qNotes || undefined }), 'Quotation issued and the client has been emailed.')}>Issue quotation</button>
          </section>
        )}

        {job.status === 'AWAITING_ENGINEER_ASSIGNMENT' && (
          <section className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Assign an engineer</h2>
            <p className="mt-1 text-sm">Verified, active engineers whose specialisations fit this service, best match first. Every point of the score is explained.</p>
            {cands.length === 0 ? <p className="mt-4 text-sm">No eligible engineers found. Verify more engineers or widen specialisations.</p> : (
              <ul className="mt-4 divide-y divide-line">
                {cands.map((c) => (
                  <li key={c.engineerId} className="py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><p className="font-semibold text-navy-900">{c.fullName} <span className="font-normal">• score {c.score}</span>{c.previouslyDeclined && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-800">Declined or timed out before</span>}</p><p className="text-sm">{c.subCounty}, {c.county} • {c.activeJobs} active job{c.activeJobs === 1 ? '' : 's'}</p></div>
                      <button className="btn-primary !py-2" onClick={() => act(() => api.post(`/admin/jobs/${job.id}/assign`, { engineerId: c.engineerId }), `Job offered to ${c.fullName}.`)}>Offer job</button>
                    </div>
                    <ul className="mt-2 list-disc pl-5 text-sm">{c.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="rounded-xl2 bg-white p-6">
          <h2 className="text-xl font-bold">Assignments</h2>
          {job.assignments.length === 0 ? <p className="mt-3 text-sm">No engineer has been offered this job yet.</p> : (
            <ul className="mt-3 divide-y divide-line text-sm">
              {job.assignments.map((a) => (
                <li key={a.id} className="py-3">
                  <p><strong className="text-navy-900">{a.engineer.user.fullName}</strong> • {jobStatusLabel(a.status)} • offered {fmtDate(a.assignedAt)}{a.status === 'PENDING' ? ` • respond by ${fmtDate(a.respondBy)}` : ''}</p>
                  {a.rejectionReason && <p>Reason: {a.rejectionReason}</p>}
                  {liveAssignment?.id === a.id && ['AWAITING_ENGINEER_ACCEPTANCE', 'ACCEPTED'].includes(job.status) && (
                    <div className="mt-2 flex flex-wrap gap-2"><input aria-label="Reason" placeholder="Reason for withdrawing" className="input !w-72" value={cancelReason[a.id] ?? ''} onChange={(e) => setCancelReason({ ...cancelReason, [a.id]: e.target.value })} />
                      <button className="btn-outline !py-2 !text-red-700" disabled={(cancelReason[a.id] ?? '').trim().length < 3} onClick={() => act(() => api.post(`/admin/jobs/${job.id}/assignments/${a.id}/cancel`, { reason: cancelReason[a.id] }), 'Assignment withdrawn; the job is back in the queue.')}>Withdraw and reassign</button></div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>


        {(job.payments.length > 0 || job.refunds.length > 0 || job.earning || job.completion) && (
          <section className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Money and completion</h2>
            {job.payments.length > 0 && <ul className="mt-3 divide-y divide-line border-y border-line text-sm">{job.payments.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{jobStatusLabel(p.purpose)} • {ksh(p.amountMinor)} • {fmtDate(p.createdAt)}</span><span>{jobStatusLabel(p.status)}{p.receiptNumber ? ` (${p.receiptNumber})` : ''}{p.reconciliation === 'MISMATCH' ? ' • MISMATCH' : ''}</span></li>)}</ul>}
            {job.earning && <p className="mt-3 text-sm">Settled: job value <strong className="text-navy-900">{ksh(job.earning.grossMinor)}</strong>, A-IOT commission {job.earning.commissionBps / 100}% = {ksh(job.earning.commissionMinor)}, engineer earns <strong className="text-navy-900">{ksh(job.earning.netMinor)}</strong> ({jobStatusLabel(job.earning.status)}).</p>}
            {job.completion && <div className="mt-3 text-sm"><h3 className="font-bold">Completion report</h3><p>{job.completion.workSummary}</p><p className="mt-1">Diagnosis: {job.completion.diagnosis}</p><p className="mt-1 whitespace-pre-wrap">Work: {job.completion.workPerformed}</p></div>}
            {job.refunds.length > 0 && <ul className="mt-3 space-y-1 text-sm">{job.refunds.map((r) => <li key={r.id}>Refund {ksh(r.amountMinor)}: {jobStatusLabel(r.status)} ({r.reason})</li>)}</ul>}
            {job.status === 'REFUND_PENDING' && job.payments.some((p) => p.status === 'SUCCEEDED') && (
              <div className="mt-4 space-y-2 border-t border-line pt-4">
                <h3 className="font-bold">Request a refund</h3>
                <div className="grid gap-2 sm:grid-cols-[1fr_8rem_2fr_auto]">
                  <select aria-label="Payment to refund" className="input" value={rf.paymentId} onChange={(e) => setRf({ ...rf, paymentId: e.target.value })}><option value="">Choose payment</option>{job.payments.filter((p) => p.status === 'SUCCEEDED').map((p) => <option key={p.id} value={p.id}>{jobStatusLabel(p.purpose)} {ksh(p.amountMinor)}</option>)}</select>
                  <input aria-label="Amount in whole KSh" placeholder="KSh" inputMode="numeric" className="input" value={rf.amount} onChange={(e) => setRf({ ...rf, amount: e.target.value.replace(/\D/g, '') })} />
                  <input aria-label="Reason" placeholder="Reason" className="input" value={rf.reason} onChange={(e) => setRf({ ...rf, reason: e.target.value })} />
                  <button className="btn-primary !py-2" disabled={!rf.paymentId || !rf.amount || rf.reason.trim().length < 5} onClick={() => act(() => api.post('/admin/refunds', { jobId: job.id, paymentId: rf.paymentId, amount: rf.amount, reason: rf.reason }), 'Refund requested. A Super Admin must approve it in Finance.')}>Request</button>
                </div>
              </div>
            )}
          </section>
        )}

        {job.quotations.length > 0 && (
          <section className="space-y-4"><h2 className="text-xl font-bold">Quotations</h2>
            {job.quotations.map((q) => (
              <article key={q.id} className="rounded-xl2 bg-white p-5">
                <div className="flex justify-between"><h3 className="font-bold">{q.number}{q.kind === 'VARIATION' ? ' (extra work)' : ''}</h3><span className="text-sm font-semibold">{jobStatusLabel(q.status)}</span></div>
                {q.reason && <p className="mt-1 text-sm">Reason: {q.reason}</p>}
                <div className="mt-3"><QuoteTable q={q} /></div>
                {q.decisionNote && <p className="mt-2 text-sm">Client note: {q.decisionNote}</p>}
                {q.clarifications.length > 0 && <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">{q.clarifications.map((c) => <li key={c.id}><strong className="text-navy-900">{c.authorRole === 'CLIENT' ? 'Client' : 'A-IOT'}:</strong> {c.message}</li>)}</ul>}
                {q.status === 'ISSUED' && (
                  <div className="mt-3 flex gap-2"><input aria-label="Reply to the client" placeholder="Reply to the client" className="input" value={reply[q.id] ?? ''} onChange={(e) => setReply({ ...reply, [q.id]: e.target.value })} />
                    <button className="btn-outline !py-2" disabled={(reply[q.id] ?? '').trim().length < 3} onClick={() => act(async () => { await api.post(`/admin/quotations/${q.id}/reply`, { message: reply[q.id] }); setReply({ ...reply, [q.id]: '' }); }, 'Reply sent.')}>Reply</button></div>
                )}
              </article>
            ))}
          </section>
        )}

        <section className="grid gap-6 md:grid-cols-2">
          <div className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Client</h2>
            <p className="mt-2 font-semibold text-navy-900">{job.client.fullName}{job.client.clientProfile?.corporateAccount ? `, ${job.client.clientProfile.corporateAccount.companyName}` : ''}</p>
            <p className="text-sm">{job.client.email} • {job.client.phone}</p>
            <h3 className="mt-4 font-bold">On site</h3><p className="text-sm">{job.contactName}, {job.contactPhone}<br />{[job.buildingName, job.estate, job.subCounty, job.county].filter(Boolean).join(', ')}<br />{job.physicalAddress}</p>
          </div>
          <div className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Request</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm">{job.description}</p>
            <p className="mt-3 text-sm">{[job.equipmentType, job.equipmentBrand, job.equipmentModel].filter(Boolean).join(' / ')} • {job.severity.toLowerCase()}{job.isUrgent ? ', urgent' : ''}</p>
            {job.attachments.length > 0 && <ul className="mt-3 divide-y divide-line border-y border-line text-sm">{job.attachments.map((a) => <li key={a.id} className="flex items-center justify-between py-2"><span className="truncate">{a.originalName} <span className="text-xs">({a.scanStatus === 'NOT_SCANNED' ? 'not virus-scanned' : a.scanStatus.toLowerCase()})</span></span><button aria-label={`Open ${a.originalName}`} className="text-electric" onClick={() => api.openFile(`/admin/jobs/${job.id}/attachments/${a.id}/download`).catch((e) => setError(e.message))}><Download size={17} /></button></li>)}</ul>}
          </div>
        </section>

        <section className="rounded-xl2 bg-white p-6">
          <h2 className="text-xl font-bold">History</h2>
          <ol className="mt-4 space-y-3 border-l-2 border-line pl-5">{[...job.history].reverse().map((h) => <li key={h.id} className="relative"><span className="absolute -left-[1.62rem] top-1.5 h-2.5 w-2.5 rounded-full bg-electric" /><p className="font-semibold text-navy-900">{jobStatusLabel(h.toStatus)} <span className="font-normal text-sm">by {h.actorRole.toLowerCase()}</span></p><p className="text-sm">{fmtDate(h.createdAt)}{h.note ? ` • ${h.note}` : ''}</p></li>)}</ol>
        </section>
      </div>
    </div>
  );
}
