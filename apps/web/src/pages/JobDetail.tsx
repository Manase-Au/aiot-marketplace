import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Download, Paperclip } from 'lucide-react';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';
import { useAuth } from '../lib/auth';
import { DisputeForm, DisputesSection, ReviewSection } from '../components/ClientExtras';
import { canTransition } from '@aiot/shared';
import { Quotation, QuoteTable, clientNextStep, jobStatusLabel, ksh, statusTone } from '../lib/jobs';

interface JobDetailData {
  id: string; reference: string; title: string; description: string; status: string; severity: string; isUrgent: boolean;
  equipmentType: string; equipmentBrand: string | null; equipmentModel: string | null; preferredDate: string | null; preferredTime: string | null;
  county: string; subCounty: string; estate: string; buildingName: string | null; physicalAddress: string; contactName: string; contactPhone: string; createdAt: string;
  service: { category: string; subcategory: string }; canCancel: boolean; canAddAttachments: boolean;
  history: { toStatus: string; actorRole: string; note: string | null; createdAt: string }[];
  attachments: { id: string; originalName: string; mimeType: string; sizeBytes: number; tag: string }[];
  quotations: Quotation[];
  amounts: { acceptedTotalMinor: string; paidMinor: string; depositDueMinor: string; finalDueMinor: string };
  payments: { id: string; purpose: string; status: string; amountMinor: string; receiptNumber: string | null; createdAt: string }[];
  completion: { workSummary: string; diagnosis: string; workPerformed: string; materialsUsed: string | null; notes: string | null; completedAt: string } | null;
  engineer: { name: string; yearsExperience: number; county: string; specialisations: string[]; assignedAt: string; acceptedAt: string | null } | null;
}

function QuotationCard({ q, jobId, onChange }: { q: Quotation; jobId: string; onChange: () => void }) {
  const [mode, setMode] = useState<'' | 'reject' | 'ask'>('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setError(''); setBusy(true); try { await fn(); setMode(''); setText(''); onChange(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  void jobId;
  const open = q.status === 'ISSUED';
  return (
    <article className="rounded-xl2 border border-line p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">{q.kind === 'VARIATION' ? 'Extra work' : 'Quotation'} {q.number}</h3>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${q.status === 'ACCEPTED' ? 'bg-emerald-50 text-emerald-800' : open ? 'bg-amber-50 text-amber-800' : 'bg-mist text-slate-600'}`}>{jobStatusLabel(q.status)}</span>
      </div>
      {q.reason && <p className="mt-2 text-sm"><strong className="text-navy-900">Why this is needed:</strong> {q.reason}</p>}
      <div className="mt-3"><QuoteTable q={q} /></div>
      {q.notes && <p className="mt-3 text-sm">{q.notes}</p>}
      {open && <p className="mt-3 text-sm">Valid until {fmtDate(q.validUntil)}. {q.kind === 'VARIATION' ? 'This work will not be charged unless you accept.' : ''}</p>}
      {q.clarifications.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-line pt-3 text-sm">{q.clarifications.map((c) => <li key={c.id}><strong className="text-navy-900">{c.authorRole === 'CLIENT' ? 'You' : 'A-IOT'}:</strong> {c.message}</li>)}</ul>
      )}
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {open && (
        <div className="mt-4 space-y-3">
          {mode === '' && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary !py-2" disabled={busy} onClick={() => run(() => api.post(`/quotations/${q.id}/accept`))}>Accept</button>
              <button className="btn-outline !py-2" onClick={() => setMode('reject')}>Reject</button>
              <button className="btn-outline !py-2" onClick={() => setMode('ask')}>Ask a question</button>
            </div>
          )}
          {mode !== '' && (
            <div className="space-y-2">
              <label className="label" htmlFor={`t${q.id}`}>{mode === 'reject' ? 'Why are you rejecting it?' : 'Your question'}</label>
              <textarea id={`t${q.id}`} rows={3} className="input" value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex gap-2">
                <button className="btn-primary !py-2" disabled={busy || text.trim().length < 3} onClick={() => run(() => api.post(`/quotations/${q.id}/${mode === 'reject' ? 'reject' : 'clarify'}`, mode === 'reject' ? { reason: text } : { message: text }))}>{mode === 'reject' ? 'Reject quotation' : 'Send question'}</button>
                <button className="btn-outline !py-2" onClick={() => setMode('')}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
      {q.status === 'REJECTED' && q.decisionNote && <p className="mt-3 text-sm">You rejected this: {q.decisionNote}</p>}
    </article>
  );
}


interface PayView { id: string; status: 'INITIATED' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT'; amountMinor: string; provider: string; receiptNumber: string | null; message: string | null; expiresAt: string }

function PaymentPanel({ job, onDone }: { job: JobDetailData; onDone: () => void }) {
  const { user } = useAuth();
  const purpose = job.status === 'AWAITING_DEPOSIT' ? 'DEPOSIT' : 'FINAL';
  const due = purpose === 'DEPOSIT' ? job.amounts.depositDueMinor : job.amounts.finalDueMinor;
  const [phone, setPhone] = useState((user?.phone ?? '').replace('+254', '0'));
  const [pay, setPay] = useState<PayView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Poll the server while the customer approves on their phone. The browser never decides: only the server's answer counts.
  useEffect(() => {
    if (pay?.status !== 'INITIATED') return;
    const t = setInterval(async () => {
      try { const next = await api.get<PayView>(`/payments/${pay.id}`); setPay(next); if (next.status === 'SUCCEEDED') onDone(); } catch { /* keep polling */ }
    }, 3000);
    return () => clearInterval(t);
  }, [pay?.id, pay?.status, onDone]);

  const start = async () => {
    setError(''); setBusy(true);
    try { setPay(await api.post<PayView>(`/jobs/${job.id}/payments`, { purpose, phone })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const simulate = async (outcome: string) => { try { const next = await api.post<PayView>(`/payments/sandbox/${pay!.id}/outcome`, { outcome }); setPay(next); if (next.status === 'SUCCEEDED') onDone(); } catch (e) { setError((e as Error).message); } };

  return (
    <section className="rounded-xl2 border-2 border-electric bg-white p-6">
      <h2 className="text-xl font-bold">{purpose === 'DEPOSIT' ? 'Pay the deposit' : 'Pay the balance'}</h2>
      <p className="mt-1">Amount due: <strong className="text-navy-900">{ksh(due)}</strong>. {purpose === 'DEPOSIT' ? 'Your engineer is only dispatched once this payment is confirmed.' : 'This completes your job.'}</p>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {pay?.status === 'INITIATED' ? (
        <div className="mt-4 space-y-3">
          <Alert kind="info"><strong>Check your phone.</strong> Enter your M-Pesa PIN to approve KSh {Number(BigInt(pay.amountMinor) / 100n).toLocaleString('en-KE')}. This page updates by itself.</Alert>
          {pay.provider === 'sandbox' && (
            <div className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-4 text-sm">
              <p className="font-semibold text-amber-900">Sandbox simulator (development only, not M-Pesa)</p>
              <p className="mt-1">This stands in for your phone. No real money moves.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-primary !py-2" onClick={() => simulate('success')}>Approve</button>
                <button className="btn-outline !py-2" onClick={() => simulate('cancelled')}>Cancel on phone</button>
                <button className="btn-outline !py-2" onClick={() => simulate('insufficient')}>Insufficient funds</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {pay && pay.status !== 'SUCCEEDED' && <Alert>{pay.status === 'CANCELLED' ? 'The payment was cancelled on your phone.' : pay.status === 'TIMED_OUT' ? 'We did not get a confirmation in time.' : `The payment did not go through${pay.message ? `: ${pay.message}` : ''}.`} You have not been charged. Try again.</Alert>}
          <div className="max-w-xs"><label className="label" htmlFor="mpesa">M-Pesa phone number</label><input id="mpesa" type="tel" inputMode="tel" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <button className="btn-primary" disabled={busy || phone.trim().length < 9} onClick={start}>{busy ? 'Sending request...' : `Pay ${ksh(due)} with M-Pesa`}</button>
        </div>
      )}
    </section>
  );
}

function ConfirmPanel({ job, onDone, setError }: { job: JobDetailData; onDone: () => void; setError: (m: string) => void }) {
  const [reporting, setReporting] = useState(false);
  const c = job.completion;
  return (
    <section className="rounded-xl2 border-2 border-electric bg-white p-6">
      <h2 className="text-xl font-bold">Is the work complete?</h2>
      {c && <dl className="mt-3 grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm"><dt>Summary</dt><dd>{c.workSummary}</dd><dt>What was wrong</dt><dd>{c.diagnosis}</dd><dt>Work done</dt><dd className="whitespace-pre-wrap">{c.workPerformed}</dd>{c.materialsUsed && <><dt>Materials</dt><dd>{c.materialsUsed}</dd></>}{c.notes && <><dt>Notes</dt><dd>{c.notes}</dd></>}</dl>}
      <p className="mt-3 text-sm">The engineer's before and after photos are in the Files section below.</p>
      {!reporting ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-primary !py-2" onClick={async () => { setError(''); try { await api.post(`/jobs/${job.id}/confirm-completion`); onDone(); } catch (e) { setError((e as Error).message); } }}>Yes, the work is complete</button>
          <button className="btn-outline !py-2" onClick={() => setReporting(true)}>Something is not right</button>
        </div>
      ) : <div className="mt-4"><DisputeForm jobId={job.id} onDone={onDone} onCancel={() => setReporting(false)} /></div>}
    </section>
  );
}

export default function JobDetail() {
  const { id } = useParams();
  const loc = useLocation();
  const flash = loc.state as { submitted?: string; failedUploads?: number } | null;
  const [job, setJob] = useState<JobDetailData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [policy, setPolicy] = useState('');

  const load = useCallback(() => api.get<JobDetailData>(`/jobs/${id}`).then(setJob).catch((e) => setError(e.message)), [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { api.get<{ cancellation: string }>('/catalogue/policies', { token: null }).then((p) => setPolicy(p.cancellation)).catch(() => undefined); }, []);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(''); setBusy(true);
    try { for (const f of Array.from(files)) { const form = new FormData(); form.append('file', f); await api.upload(`/jobs/${id}/attachments`, form); } await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (!job) return <div className="container-x py-16">{error ? <Alert>{error}</Alert> : 'Loading...'}</div>;
  const openQuotes = job.quotations.filter((q) => q.status === 'ISSUED');
  const otherQuotes = job.quotations.filter((q) => q.status !== 'ISSUED');

  return (
    <div className="bg-mist py-10">
      <div className="container-x max-w-4xl space-y-6">
        <Link to="/dashboard" className="text-sm font-semibold text-electric hover:underline">All jobs</Link>
        {flash?.submitted && <Alert kind="success">Request {flash.submitted} submitted.{flash.failedUploads ? ` ${flash.failedUploads} file(s) could not be uploaded; add them below.` : ''}</Alert>}
        {error && <Alert>{error}</Alert>}

        <header className="rounded-xl2 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-sm">{job.reference} • {job.service.category}: {job.service.subcategory}</p><h1 className="mt-1 text-3xl font-extrabold">{job.title}</h1></div>
            <span className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${statusTone(job.status)}`}>{jobStatusLabel(job.status)}</span>
          </div>
          {clientNextStep[job.status] && <p className="mt-4 text-navy-900">{clientNextStep[job.status]}</p>}
          {job.status === 'CANCELLED' && <p className="mt-4">This request was cancelled.</p>}
        </header>

        {job.engineer && (
          <section className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Your engineer</h2>
            <p className="mt-2 text-lg font-semibold text-navy-900">{job.engineer.name}</p>
            <p className="text-sm">Verified by A-IOT • {job.engineer.yearsExperience} years of experience • {job.engineer.county}</p>
            <ul className="mt-3 flex flex-wrap gap-2">{job.engineer.specialisations.map((s) => <li key={s} className="rounded-full bg-electric-100 px-3 py-1 text-sm font-semibold text-navy-900">{s}</li>)}</ul>
            <p className="mt-3 text-sm">Assigned {fmtDate(job.engineer.assignedAt)}{job.engineer.acceptedAt ? `, accepted ${fmtDate(job.engineer.acceptedAt)}` : ''}.</p>
          </section>
        )}

        {(job.status === 'AWAITING_DEPOSIT' || job.status === 'AWAITING_FINAL_PAYMENT') && <PaymentPanel job={job} onDone={load} />}
        {job.status === 'AWAITING_CLIENT_CONFIRMATION' && <ConfirmPanel job={job} onDone={load} setError={setError} />}

        <DisputesSection jobId={job.id} reloadKey={job.history.length} onChange={load} />
        {(job.status === 'PAYMENT_COMPLETED' || job.status === 'CLOSED') && <ReviewSection jobId={job.id} />}

        {openQuotes.length > 0 && <section className="space-y-4"><h2 className="text-xl font-bold">Waiting for your decision</h2>{openQuotes.map((q) => <QuotationCard key={q.id} q={q} jobId={job.id} onChange={load} />)}</section>}

        <section className="rounded-xl2 bg-white p-6">
          <h2 className="text-xl font-bold">Request details</h2>
          <dl className="mt-4 grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt>Problem</dt><dd className="whitespace-pre-wrap">{job.description}</dd>
            <dt>Equipment</dt><dd>{[job.equipmentType, job.equipmentBrand, job.equipmentModel].filter(Boolean).join(' / ')}</dd>
            <dt>Severity</dt><dd>{job.severity.toLowerCase()}{job.isUrgent ? ', urgent' : ''}</dd>
            <dt>Preferred time</dt><dd>{[job.preferredDate?.slice(0, 10), job.preferredTime].filter(Boolean).join(' at ') || 'No preference'}</dd>
            <dt>Location</dt><dd>{[job.buildingName, job.estate, job.subCounty, job.county].filter(Boolean).join(', ')}<br />{job.physicalAddress}</dd>
            <dt>Contact on site</dt><dd>{job.contactName}, {job.contactPhone}</dd>
          </dl>
        </section>

        <section className="rounded-xl2 bg-white p-6">
          <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold">Files</h2>
            {job.canAddAttachments && <label className={`btn-outline !py-2 cursor-pointer ${busy ? 'opacity-60' : ''}`}><Paperclip size={16} />{busy ? 'Uploading...' : 'Add files'}<input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4" className="sr-only" disabled={busy} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} /></label>}</div>
          {job.attachments.length === 0 ? <p className="mt-3 text-sm">No files attached.</p> : (
            <ul className="mt-3 divide-y divide-line border-y border-line text-sm">{job.attachments.map((a) => (
              <li key={a.id} className="flex items-center justify-between py-2"><span className="truncate">{a.originalName} <span className="text-slate-500">({(a.sizeBytes / 1048576).toFixed(1)} MB){a.tag === 'BEFORE' ? ', engineer photo: before' : a.tag === 'AFTER' ? ', engineer photo: after' : ''}</span></span>
                <button aria-label={`Open ${a.originalName}`} className="text-electric" onClick={() => api.openFile(`/jobs/${job.id}/attachments/${a.id}/download`).catch((e) => setError(e.message))}><Download size={17} /></button></li>
            ))}</ul>
          )}
        </section>

        {job.payments.length > 0 && (
          <section className="rounded-xl2 bg-white p-6">
            <h2 className="text-xl font-bold">Payments</h2>
            <ul className="mt-3 divide-y divide-line border-y border-line text-sm">{job.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{p.purpose === 'DEPOSIT' ? 'Deposit' : 'Final payment'} • {ksh(p.amountMinor)} • {fmtDate(p.createdAt)}</span>
                <span className={p.status === 'SUCCEEDED' ? 'font-semibold text-emerald-800' : ''}>{jobStatusLabel(p.status)}{p.receiptNumber ? ` (${p.receiptNumber})` : ''}</span></li>))}</ul>
            <p className="mt-3 text-sm">Paid so far: <strong className="text-navy-900">{ksh(job.amounts.paidMinor)}</strong> of {ksh(job.amounts.acceptedTotalMinor)}</p>
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              {job.payments.filter((p) => p.status === 'SUCCEEDED').map((p) => <button key={p.id} className="font-semibold text-electric hover:underline" onClick={() => api.download(`/payments/${p.id}/receipt.pdf`, `receipt-${p.receiptNumber ?? p.id.slice(0, 8)}.pdf`).catch((e) => setError(e.message))}>Receipt: {p.purpose === 'DEPOSIT' ? 'deposit' : 'final payment'}</button>)}
              {(job.status === 'PAYMENT_COMPLETED' || job.status === 'CLOSED') && <button className="font-semibold text-electric hover:underline" onClick={() => api.download(`/jobs/${job.id}/invoice.pdf`, `invoice-${job.reference}.pdf`).catch((e) => setError(e.message))}>Download invoice</button>}
            </div>
          </section>
        )}

        {otherQuotes.length > 0 && <section className="space-y-4"><h2 className="text-xl font-bold">Quotation history</h2>{otherQuotes.map((q) => <QuotationCard key={q.id} q={q} jobId={job.id} onChange={load} />)}</section>}

        <section className="rounded-xl2 bg-white p-6">
          <h2 className="text-xl font-bold">Progress</h2>
          <ol className="mt-4 space-y-3 border-l-2 border-line pl-5">
            {[...job.history].reverse().map((h, i) => (
              <li key={i} className="relative"><span className="absolute -left-[1.62rem] top-1.5 h-2.5 w-2.5 rounded-full bg-electric" />
                <p className="font-semibold text-navy-900">{jobStatusLabel(h.toStatus)}</p><p className="text-sm">{fmtDate(h.createdAt)}{h.note ? ` • ${h.note}` : ''}</p></li>
            ))}
          </ol>
        </section>

        {canTransition(job.status as never, 'DISPUTED', 'CLIENT') && job.status !== 'AWAITING_CLIENT_CONFIRMATION' && !reportOpen && <button className="text-sm font-semibold text-electric hover:underline" onClick={() => setReportOpen(true)}>Report a problem with this job</button>}
        {reportOpen && <section className="rounded-xl2 bg-white p-6"><h2 className="text-xl font-bold">Report a problem</h2><div className="mt-3"><DisputeForm jobId={job.id} onDone={() => { setReportOpen(false); void load(); }} onCancel={() => setReportOpen(false)} /></div></section>}

        {job.canCancel && (
          <section className="rounded-xl2 bg-white p-6">
            {!cancelling ? <button className="font-semibold text-red-700 hover:underline" onClick={() => setCancelling(true)}>Cancel this request</button> : (
              <div className="space-y-3">
                <label className="label" htmlFor="cr">Reason (optional)</label>
                <textarea id="cr" rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="flex gap-2">
                  <button className="btn-dark !py-2" onClick={async () => { try { await api.post(`/jobs/${job.id}/cancel`, { reason: reason || undefined }); setCancelling(false); await load(); } catch (e) { setError((e as Error).message); } }}>Confirm cancellation</button>
                  <button className="btn-outline !py-2" onClick={() => setCancelling(false)}>Keep request</button>
                </div>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">{policy || 'You can cancel until the deposit has been paid.'}</p>
          </section>
        )}
      </div>
    </div>
  );
}
