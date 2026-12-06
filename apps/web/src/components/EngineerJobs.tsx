import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { QUOTE_ITEM_KINDS } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, fmtDate } from './ui';
import { jobStatusLabel, ksh, statusTone } from '../lib/jobs';

interface Offer {
  assignmentId: string; assignmentStatus: string; respondBy: string; assignedAt: string; detailsReleased: boolean;
  job: { id: string; reference: string; title: string; description: string; status: string; severity: string; isUrgent: boolean; service: string; equipmentType: string; equipmentBrand: string | null; equipmentModel: string | null;
    county: string; subCounty: string; estate: string; buildingName?: string | null; physicalAddress?: string; latitude?: string | null; longitude?: string | null; contactName?: string; contactPhone?: string; attachments?: { id: string; originalName: string }[] };
}
type Scope = 'pending' | 'active' | 'history';
type Tab = Scope | 'earnings' | 'disputes' | 'reviews';
const NEXT: Record<string, { to: string; label: string }[]> = {
  ACCEPTED: [{ to: 'EN_ROUTE', label: 'I am on my way' }, { to: 'ENGINEER_ARRIVED', label: 'I have arrived' }],
  EN_ROUTE: [{ to: 'ENGINEER_ARRIVED', label: 'I have arrived' }],
  ENGINEER_ARRIVED: [{ to: 'IN_PROGRESS', label: 'Start work' }],
  IN_PROGRESS: [{ to: 'AWAITING_PARTS', label: 'Waiting for parts' }],
  AWAITING_PARTS: [{ to: 'IN_PROGRESS', label: 'Resume work' }],
};
const CAN_VARY = ['ENGINEER_ARRIVED', 'IN_PROGRESS', 'AWAITING_PARTS'];

function VariationForm({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [reason, setReason] = useState(''); const [desc, setDesc] = useState(''); const [kind, setKind] = useState('MATERIALS'); const [qty, setQty] = useState('1'); const [price, setPrice] = useState('');
  const [error, setError] = useState(''); const [sent, setSent] = useState(false);
  const submit = async () => {
    setError('');
    try { await api.post(`/engineers/me/jobs/${jobId}/variations`, { reason, taxPercent: 0, items: [{ kind, description: desc, quantity: Number(qty), unitPrice: price }] }); setSent(true); onDone(); }
    catch (e) { setError((e as Error).message); }
  };
  if (sent) return <Alert kind="success">Sent to the client. It is only charged if they approve it.</Alert>;
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-mist p-4">
      <p className="text-sm font-semibold text-navy-900">Propose extra work (client must approve before it is charged)</p>
      {error && <Alert>{error}</Alert>}
      <input aria-label="Why is extra work needed" placeholder="Why is extra work needed?" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr_5rem_8rem]">
        <select aria-label="Type" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>{QUOTE_ITEM_KINDS.map((k) => <option key={k} value={k}>{k[0] + k.slice(1).toLowerCase()}</option>)}</select>
        <input aria-label="Description" placeholder="Description" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <input aria-label="Quantity" type="number" min={1} className="input" value={qty} onChange={(e) => setQty(e.target.value)} />
        <input aria-label="Unit price in KSh" placeholder="Unit price" inputMode="decimal" className="input" value={price} onChange={(e) => setPrice(e.target.value)} />
      </div>
      <button className="btn-primary !py-2" disabled={reason.length < 10 || desc.length < 2 || !price} onClick={submit}>Send to client</button>
    </div>
  );
}


function CompletionForm({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [f, setF] = useState({ workSummary: '', diagnosis: '', workPerformed: '', materialsUsed: '', notes: '' });
  const [photos, setPhotos] = useState<{ BEFORE: string[]; AFTER: string[] }>({ BEFORE: [], AFTER: [] });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const upload = async (tag: 'BEFORE' | 'AFTER', list: FileList | null) => {
    setError('');
    try { for (const file of Array.from(list ?? [])) { const form = new FormData(); form.append('tag', tag); form.append('file', file); await api.upload(`/engineers/me/jobs/${jobId}/photos`, form); setPhotos((p) => ({ ...p, [tag]: [...p[tag], file.name] })); } }
    catch (e) { setError((e as Error).message); }
  };
  const submit = async () => { setError(''); setBusy(true); try { await api.post(`/engineers/me/jobs/${jobId}/completion`, f); onDone(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-mist p-4">
      <p className="text-sm font-semibold text-navy-900">Completion report</p>
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        {(['BEFORE', 'AFTER'] as const).map((tag) => (
          <div key={tag}><p className="text-sm font-semibold text-navy-900">{tag === 'BEFORE' ? 'Before' : 'After'} photos ({photos[tag].length})</p>
            <label className="btn-outline mt-1 cursor-pointer !py-2">Add photos<input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void upload(tag, e.target.files); e.target.value = ''; }} /></label>
            {photos[tag].length > 0 && <p className="mt-1 truncate text-xs">{photos[tag].join(', ')}</p>}</div>
        ))}
      </div>
      <input aria-label="Work summary" placeholder="Work summary" className="input" value={f.workSummary} onChange={set('workSummary')} />
      <input aria-label="Diagnosis" placeholder="What was wrong (diagnosis)" className="input" value={f.diagnosis} onChange={set('diagnosis')} />
      <textarea aria-label="Work performed" placeholder="Work performed" rows={3} className="input" value={f.workPerformed} onChange={set('workPerformed')} />
      <input aria-label="Materials used" placeholder="Materials used (optional)" className="input" value={f.materialsUsed} onChange={set('materialsUsed')} />
      <input aria-label="Notes" placeholder="Additional notes (optional)" className="input" value={f.notes} onChange={set('notes')} />
      <button className="btn-primary !py-2" disabled={busy || !photos.BEFORE.length || !photos.AFTER.length || f.workSummary.length < 10 || f.diagnosis.length < 5 || f.workPerformed.length < 10} onClick={submit}>{busy ? 'Submitting...' : 'Submit completion report'}</button>
      <p className="text-xs text-slate-500">At least one before and one after photo are required. The client then confirms the work and pays the balance.</p>
    </div>
  );
}

interface Earnings {
  totals: { pendingPayoutMinor: string; inPayoutMinor: string; paidMinor: string; grossMinor: string; commissionMinor: string };
  earnings: { id: string; job: { reference: string; title: string }; grossMinor: string; commissionBps: number; commissionMinor: string; netMinor: string; status: string; createdAt: string }[];
  payouts: { id: string; status: string; amountMinor: string; receiptNumber: string | null; paidAt: string | null; createdAt: string; failureReason: string | null }[];
}

function EngineerEarnings() {
  const [d, setD] = useState<Earnings | null>(null); const [error, setError] = useState('');
  useEffect(() => { api.get<Earnings>('/engineers/me/earnings').then(setD).catch((e) => setError(e.message)); }, []);
  if (error) return <Alert>{error}</Alert>;
  if (!d) return <p>Loading...</p>;
  const cards: [string, string][] = [['Awaiting payout', d.totals.pendingPayoutMinor], ['Being paid out', d.totals.inPayoutMinor], ['Paid to you', d.totals.paidMinor]];
  return (
    <div className="space-y-5">
      <dl className="grid gap-3 sm:grid-cols-3">{cards.map(([t, v]) => <div key={t} className="rounded-xl2 border border-line bg-white p-4"><dt className="text-sm">{t}</dt><dd className="font-display text-xl font-bold text-navy-900">{ksh(v)}</dd></div>)}</dl>
      <div className="overflow-x-auto rounded-xl2 border border-line bg-white">
        <table className="w-full min-w-[560px] text-left text-sm"><thead className="border-b border-line text-navy-900"><tr><th className="p-3">Job</th><th className="p-3 text-right">Job value</th><th className="p-3 text-right">Commission</th><th className="p-3 text-right">Your earnings</th><th className="p-3">Status</th></tr></thead>
          <tbody>{d.earnings.length === 0 && <tr><td colSpan={5} className="p-6 text-center">Earnings appear here once a customer has paid in full.</td></tr>}
            {d.earnings.map((e) => <tr key={e.id} className="border-b border-line last:border-0"><td className="p-3">{e.job.reference}<div className="text-xs">{e.job.title}</div></td><td className="p-3 text-right">{ksh(e.grossMinor)}</td><td className="p-3 text-right">{ksh(e.commissionMinor)} ({e.commissionBps / 100}%)</td><td className="p-3 text-right font-semibold text-navy-900">{ksh(e.netMinor)}</td><td className="p-3">{jobStatusLabel(e.status)}</td></tr>)}</tbody></table>
      </div>
      {d.payouts.length > 0 && <div className="rounded-xl2 border border-line bg-white p-5"><h3 className="font-bold">Payouts</h3>
        <ul className="mt-2 divide-y divide-line text-sm">{d.payouts.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{ksh(p.amountMinor)} • {fmtDate(p.createdAt)}</span><span>{jobStatusLabel(p.status)}{p.receiptNumber ? ` (${p.receiptNumber})` : ''}{p.failureReason ? ` • ${p.failureReason}` : ''}</span></li>)}</ul>
        <p className="mt-3 text-xs text-slate-500">A payout shows "Paid" only after M-Pesa confirms it was sent to your verified phone number.</p></div>}
    </div>
  );
}


interface DisputeRow { id: string; category: string; description: string; status: string; decision: string | null; decisionNote: string | null; job: { reference: string; title: string }; messages: { id: string; authorRole: string; body: string; createdAt: string }[]; evidence: { id: string; uploaderRole: string; originalName: string }[] }

function EngineerDisputes() {
  const [rows, setRows] = useState<DisputeRow[] | null>(null); const [error, setError] = useState(''); const [msg, setMsg] = useState<Record<string, string>>({});
  const load = useCallback(() => { api.get<DisputeRow[]>('/engineers/me/disputes').then(setRows).catch((e) => setError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); load(); } catch (e) { setError((e as Error).message); } };
  if (!rows) return error ? <Alert>{error}</Alert> : <p>Loading...</p>;
  if (rows.length === 0) return <p className="rounded-xl2 border border-line bg-white p-6 text-sm">No disputes on your jobs.</p>;
  return (
    <div className="space-y-4">{error && <Alert>{error}</Alert>}
      <p className="text-sm">Add your side of the story and any evidence. An A-IOT administrator decides; you will not see the customer's contact details.</p>
      {rows.map((d) => (
        <article key={d.id} className="rounded-xl2 border border-line bg-white p-5">
          <p className="text-sm">{d.job.reference} • {d.job.title} • <strong>{jobStatusLabel(d.status)}</strong></p>
          <h3 className="mt-1 font-bold text-navy-900">{jobStatusLabel(d.category)}</h3><p className="mt-1 whitespace-pre-wrap text-sm">{d.description}</p>
          {d.decision && <Alert kind="info"><strong>Decision:</strong> {jobStatusLabel(d.decision)}. {d.decisionNote}</Alert>}
          {d.evidence.length > 0 && <ul className="mt-2 text-sm">{d.evidence.map((e) => <li key={e.id}><button className="inline-flex items-center gap-1.5 text-electric hover:underline" onClick={() => api.openFile(`/disputes/${d.id}/evidence/${e.id}/download`).catch((x) => setError(x.message))}><Download size={14} />{e.originalName}</button> <span className="text-xs text-slate-500">from {e.uploaderRole.toLowerCase()}</span></li>)}</ul>}
          {d.messages.length > 0 && <ul className="mt-2 space-y-2 text-sm">{d.messages.map((m) => <li key={m.id} className="rounded-lg bg-mist p-3"><strong className="text-navy-900">{m.authorRole === 'ENGINEER' ? 'You' : m.authorRole === 'ADMIN' ? 'A-IOT' : 'Customer'}</strong> • {fmtDate(m.createdAt)}<p className="mt-1 whitespace-pre-wrap">{m.body}</p></li>)}</ul>}
          {['OPEN', 'UNDER_REVIEW', 'APPEALED'].includes(d.status) && (
            <div className="mt-3 space-y-2"><textarea aria-label="Your response" placeholder="Your response" rows={2} className="input" value={msg[d.id] ?? ''} onChange={(e) => setMsg({ ...msg, [d.id]: e.target.value })} />
              <div className="flex flex-wrap gap-2"><button className="btn-primary !py-1.5" disabled={(msg[d.id] ?? '').trim().length < 2} onClick={() => run(async () => { await api.post(`/disputes/${d.id}/messages`, { body: msg[d.id] }); setMsg({ ...msg, [d.id]: '' }); })}>Send response</button>
                <label className="btn-outline cursor-pointer !py-1.5">Add evidence<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => { const form = new FormData(); form.append('file', f); await api.upload(`/disputes/${d.id}/evidence`, form); }); }} /></label></div></div>)}
        </article>))}
    </div>
  );
}

interface ReviewData { average: { overall: number | null; technical: number | null; professionalism: number | null; punctuality: number | null; communication: number | null }; count: number; items: { id: string; overall: number; technical: number; professionalism: number; punctuality: number; communication: number; comment: string | null; status: string; createdAt: string; job: { reference: string } }[] }

function EngineerReviews() {
  const [d, setD] = useState<ReviewData | null>(null); const [error, setError] = useState('');
  const load = useCallback(() => { api.get<ReviewData>('/engineers/me/reviews').then(setD).catch((e) => setError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  if (error) return <Alert>{error}</Alert>;
  if (!d) return <p>Loading...</p>;
  const f = (n: number | null) => (n === null ? 'n/a' : n.toFixed(1));
  const report = async (id: string) => { const reason = prompt('Why should this review be checked? (for example, the customer was not on site)'); if (!reason) return; try { await api.post(`/engineers/me/reviews/${id}/report`, { reason }); load(); } catch (e) { setError((e as Error).message); } };
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-5">{([['Overall', d.average.overall], ['Technical', d.average.technical], ['Professionalism', d.average.professionalism], ['Punctuality', d.average.punctuality], ['Communication', d.average.communication]] as [string, number | null][]).map(([t, v]) => <div key={t} className="rounded-xl2 border border-line bg-white p-3"><dt className="text-xs">{t}</dt><dd className="font-display text-xl font-bold text-navy-900">{f(v)}</dd></div>)}</dl>
      <p className="text-sm">{d.count} review{d.count === 1 ? '' : 's'}. Ratings shown to customers appear once you have three.</p>
      {d.items.length === 0 ? <p className="rounded-xl2 border border-line bg-white p-6 text-sm">No reviews yet.</p> : d.items.map((r) => (
        <article key={r.id} className="rounded-xl2 border border-line bg-white p-4 text-sm"><p><strong className="text-navy-900">{r.overall}/5</strong> • {r.job.reference} • {fmtDate(r.createdAt)}{r.status === 'REPORTED' ? ' • under review by A-IOT' : ''}</p>
          <p className="mt-1">Technical {r.technical}, professionalism {r.professionalism}, punctuality {r.punctuality}, communication {r.communication}</p>{r.comment && <p className="mt-1 italic">“{r.comment}”</p>}
          {r.status === 'VISIBLE' && <button className="mt-2 text-xs font-semibold text-electric hover:underline" onClick={() => report(r.id)}>Report this review</button>}</article>))}
    </div>
  );
}

function OfferCard({ o, scope, reload, setError }: { o: Offer; scope: Scope; reload: () => void; setError: (m: string) => void }) {
  const [declining, setDeclining] = useState(false); const [reason, setReason] = useState(''); const [vary, setVary] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); reload(); } catch (e) { setError((e as Error).message); } };
  const j = o.job;
  return (
    <article className="rounded-xl2 border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="text-sm">{j.reference} • {j.service}</p><h3 className="text-lg font-bold">{j.title}{j.isUrgent && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-800">Urgent</span>}</h3></div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusTone(j.status)}`}>{jobStatusLabel(o.assignmentStatus === 'ACCEPTED' ? j.status : o.assignmentStatus)}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{j.description}</p>
      <p className="mt-2 text-sm">{[j.equipmentType, j.equipmentBrand, j.equipmentModel].filter(Boolean).join(' / ')} • severity {j.severity.toLowerCase()} • {j.estate}, {j.subCounty}, {j.county}</p>
      {o.detailsReleased ? (
        <div className="mt-3 rounded-lg bg-electric-100 p-3 text-sm">
          <p><strong className="text-navy-900">On site:</strong> {j.contactName}, <a className="font-semibold text-electric" href={`tel:${j.contactPhone}`}>{j.contactPhone}</a></p>
          <p>{[j.buildingName, j.physicalAddress].filter(Boolean).join(', ')}</p>
          {j.latitude && j.longitude && <a className="font-semibold text-electric hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${j.latitude},${j.longitude}`}>Get directions</a>}
          {j.attachments && j.attachments.length > 0 && <ul className="mt-2 space-y-1">{j.attachments.map((a) => <li key={a.id}><button className="inline-flex items-center gap-1.5 text-electric hover:underline" onClick={() => api.openFile(`/engineers/me/jobs/${j.id}/attachments/${a.id}/download`)}><Download size={14} />{a.originalName}</button></li>)}</ul>}
        </div>
      ) : scope === 'pending' && <p className="mt-3 text-sm text-slate-500">The exact address and customer contact are shared after you accept.</p>}

      {scope === 'pending' && (
        <div className="mt-4">
          <p className="text-sm">Respond by <strong className="text-navy-900">{fmtDate(o.respondBy)}</strong></p>
          {!declining ? (
            <div className="mt-3 flex gap-2"><button className="btn-primary !py-2" onClick={() => run(() => api.post(`/engineers/me/assignments/${o.assignmentId}/accept`))}>Accept job</button><button className="btn-outline !py-2" onClick={() => setDeclining(true)}>Decline</button></div>
          ) : (
            <div className="mt-3 space-y-2"><input aria-label="Reason for declining" placeholder="Reason for declining" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2"><button className="btn-dark !py-2" disabled={reason.trim().length < 3} onClick={() => run(() => api.post(`/engineers/me/assignments/${o.assignmentId}/reject`, { reason }))}>Confirm decline</button><button className="btn-outline !py-2" onClick={() => setDeclining(false)}>Back</button></div></div>
          )}
        </div>
      )}
      {scope === 'active' && (
        <div className="mt-4">
          <div className="flex flex-wrap gap-2">
            {(NEXT[j.status] ?? []).map((n) => <button key={n.to} className="btn-primary !py-2" onClick={() => run(() => api.post(`/engineers/me/assignments/${o.assignmentId}/progress`, { to: n.to }))}>{n.label}</button>)}
            {CAN_VARY.includes(j.status) && <button className="btn-outline !py-2" onClick={() => setVary(!vary)}>Extra work</button>}
          </div>
          {vary && <VariationForm jobId={j.id} onDone={reload} />}
          {j.status === 'IN_PROGRESS' && <CompletionForm jobId={j.id} onDone={reload} />}
        </div>
      )}
    </article>
  );
}

export default function EngineerJobs() {
  const [tab, setTab] = useState<Tab>('pending');
  const scope: Scope = (['earnings', 'disputes', 'reviews'] as Tab[]).includes(tab) ? 'pending' : (tab as Scope);
  const [items, setItems] = useState<Offer[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { if (!['earnings', 'disputes', 'reviews'].includes(tab)) api.get<Offer[]>(`/engineers/me/assignments?scope=${scope}`).then(setItems).catch((e) => setError(e.message)); }, [scope, tab]);
  useEffect(() => { setItems(null); void load(); }, [load]);
  const tabs: [Tab, string][] = [['pending', 'Offers'], ['active', 'Active jobs'], ['history', 'History'], ['earnings', 'Earnings'], ['disputes', 'Disputes'], ['reviews', 'Ratings']];
  return (
    <section className="space-y-4">
      <div className="flex gap-2" role="tablist" aria-label="Jobs">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-navy-900 text-white' : 'bg-white text-navy-900 border border-line'}`}>{l}</button>)}
      </div>
      {error && <Alert>{error}</Alert>}
      {tab === 'earnings' ? <EngineerEarnings /> : tab === 'disputes' ? <EngineerDisputes /> : tab === 'reviews' ? <EngineerReviews /> : items === null ? <p>Loading...</p> : items.length === 0 ? <p className="rounded-xl2 border border-line bg-white p-6 text-sm">{scope === 'pending' ? 'No job offers right now. You will get an email when A-IOT offers you a job.' : scope === 'active' ? 'You have no active jobs.' : 'No past jobs yet.'}</p>
        : items.map((o) => <OfferCard key={o.assignmentId} o={o} scope={scope} reload={load} setError={setError} />)}
    </section>
  );
}
