import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { DISPUTE_CATEGORIES, disputeCategoryLabel } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, fmtDate } from './ui';
import { jobStatusLabel } from '../lib/jobs';

/** Opens a dispute. Used both from the confirmation panel and from the "report a problem" card. */
export function DisputeForm({ jobId, onDone, onCancel }: { jobId: string; onDone: () => void; onCancel?: () => void }) {
  const [category, setCategory] = useState<string>('POOR_WORKMANSHIP'); const [description, setDescription] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async () => { setError(''); setBusy(true); try { await api.post(`/jobs/${jobId}/disputes`, { category, description }); onDone(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      <div><label className="label" htmlFor="dc">What went wrong?</label><select id="dc" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{DISPUTE_CATEGORIES.map((c) => <option key={c} value={c}>{disputeCategoryLabel(c)}</option>)}</select></div>
      <div><label className="label" htmlFor="dd">Tell us what happened</label><textarea id="dd" rows={4} className="input" value={description} onChange={(e) => setDescription(e.target.value)} /><p className="mt-1 text-xs text-slate-500">You can add photos or video after you submit. A-IOT investigates every dispute and refunds are never automatic.</p></div>
      <div className="flex gap-2"><button className="btn-dark !py-2" disabled={busy || description.trim().length < 20} onClick={submit}>Open dispute</button>{onCancel && <button className="btn-outline !py-2" onClick={onCancel}>Back</button>}</div>
    </div>
  );
}

interface DisputeView { id: string; category: string; description: string; status: string; decision: string | null; decisionNote: string | null; decidedAt: string | null; finalDecision: boolean; appealedAt: string | null; createdAt: string;
  messages: { id: string; authorRole: string; body: string; createdAt: string }[]; evidence: { id: string; uploaderRole: string; originalName: string }[] }

export function DisputesSection({ jobId, reloadKey, onChange }: { jobId: string; reloadKey?: number; onChange: () => void }) {
  const [items, setItems] = useState<DisputeView[]>([]); const [error, setError] = useState('');
  const [msg, setMsg] = useState<Record<string, string>>({}); const [appeal, setAppeal] = useState<Record<string, string>>({}); const [appealing, setAppealing] = useState<string | null>(null);
  const load = useCallback(() => { api.get<DisputeView[]>(`/jobs/${jobId}/disputes`).then(setItems).catch((e) => setError(e.message)); }, [jobId]);
  useEffect(() => { load(); }, [load, reloadKey]);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); load(); onChange(); } catch (e) { setError((e as Error).message); } };
  if (items.length === 0) return null;
  const decisionText: Record<string, string> = { DISMISSED: 'The work was upheld.', REWORK: 'The engineer will return to put it right.', REFUND_FULL: 'A full refund was approved in principle.', REFUND_PARTIAL: 'A partial refund was approved in principle.' };
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold">Your dispute</h2>{error && <Alert>{error}</Alert>}
      {items.map((d) => (
        <article key={d.id} className="rounded-xl2 border border-line bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-navy-900">{disputeCategoryLabel(d.category)}</h3><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">{d.status === 'UNDER_REVIEW' ? 'Being investigated' : d.status === 'APPEALED' ? 'Appeal under review' : jobStatusLabel(d.status)}</span></div>
          <p className="mt-2 whitespace-pre-wrap text-sm">{d.description}</p>
          {d.decision && <Alert kind="info"><strong>Decision{d.finalDecision ? ' (final)' : ''}:</strong> {decisionText[d.decision]} {d.decisionNote}{d.decision.startsWith('REFUND') ? ' The refund still has to be approved and paid by A-IOT.' : ''}</Alert>}
          {d.evidence.length > 0 && <ul className="mt-3 space-y-1 text-sm">{d.evidence.map((e) => <li key={e.id}><button className="inline-flex items-center gap-1.5 text-electric hover:underline" onClick={() => api.openFile(`/disputes/${d.id}/evidence/${e.id}/download`).catch((x) => setError(x.message))}><Download size={14} />{e.originalName}</button> <span className="text-xs text-slate-500">from {e.uploaderRole === 'CLIENT' ? 'you' : e.uploaderRole.toLowerCase()}</span></li>)}</ul>}
          {d.messages.length > 0 && <ul className="mt-3 space-y-2 text-sm">{d.messages.map((m) => <li key={m.id} className="rounded-lg bg-mist p-3"><strong className="text-navy-900">{m.authorRole === 'CLIENT' ? 'You' : m.authorRole === 'ADMIN' ? 'A-IOT' : 'Engineer'}</strong> • {fmtDate(m.createdAt)}<p className="mt-1 whitespace-pre-wrap">{m.body}</p></li>)}</ul>}
          {['OPEN', 'UNDER_REVIEW', 'APPEALED'].includes(d.status) && (
            <div className="mt-3 space-y-2"><textarea aria-label="Add a message" placeholder="Add a message" rows={2} className="input" value={msg[d.id] ?? ''} onChange={(e) => setMsg({ ...msg, [d.id]: e.target.value })} />
              <div className="flex flex-wrap gap-2"><button className="btn-outline !py-1.5" disabled={(msg[d.id] ?? '').trim().length < 2} onClick={() => run(async () => { await api.post(`/disputes/${d.id}/messages`, { body: msg[d.id] }); setMsg({ ...msg, [d.id]: '' }); })}>Send</button>
                <label className="btn-outline cursor-pointer !py-1.5">Add photo, video or PDF<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => { const form = new FormData(); form.append('file', f); await api.upload(`/disputes/${d.id}/evidence`, form); }); }} /></label></div></div>)}
          {d.status === 'RESOLVED' && !d.finalDecision && !d.appealedAt && (
            appealing === d.id ? (
              <div className="mt-3 space-y-2"><label className="label" htmlFor={`ap${d.id}`}>Why do you disagree with the decision?</label><textarea id={`ap${d.id}`} rows={3} className="input" value={appeal[d.id] ?? ''} onChange={(e) => setAppeal({ ...appeal, [d.id]: e.target.value })} />
                <div className="flex gap-2"><button className="btn-dark !py-1.5" disabled={(appeal[d.id] ?? '').trim().length < 20} onClick={() => run(async () => { await api.post(`/disputes/${d.id}/appeal`, { note: appeal[d.id] }); setAppealing(null); })}>Submit appeal</button><button className="btn-outline !py-1.5" onClick={() => setAppealing(null)}>Back</button></div></div>
            ) : <button className="mt-3 text-sm font-semibold text-electric hover:underline" onClick={() => setAppealing(d.id)}>I disagree: appeal this decision (within 7 days)</button>)}
        </article>))}
    </section>
  );
}

const CRITERIA: [string, string][] = [['technical', 'Technical competence'], ['professionalism', 'Professionalism'], ['punctuality', 'Punctuality'], ['communication', 'Communication'], ['overall', 'Overall satisfaction']];

export function ReviewSection({ jobId }: { jobId: string }) {
  const [existing, setExisting] = useState<{ overall: number; comment: string | null; status: string } | null | undefined>(undefined);
  const [r, setR] = useState<Record<string, number>>({ technical: 5, professionalism: 5, punctuality: 5, communication: 5, overall: 5 }); const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => { api.get<typeof existing>(`/jobs/${jobId}/review`).then((x) => setExisting(x ?? null)).catch((e) => setError(e.message)); }, [jobId]);
  useEffect(() => { load(); }, [load]);
  if (existing === undefined) return null;
  if (existing) return <section className="rounded-xl2 bg-white p-6"><h2 className="text-xl font-bold">Your review</h2><p className="mt-2 text-sm">You rated this engineer {existing.overall} out of 5. Thank you.{existing.comment ? ` “${existing.comment}”` : ''}</p></section>;
  const submit = async () => { setError(''); try { await api.post(`/jobs/${jobId}/review`, { ...r, comment: comment || undefined }); load(); } catch (e) { setError((e as Error).message); } };
  return (
    <section className="rounded-xl2 bg-white p-6"><h2 className="text-xl font-bold">How was your engineer?</h2><p className="mt-1 text-sm">Reviews help other customers and cannot be changed once submitted.</p>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">{CRITERIA.map(([k, l]) => <div key={k}><label className="label" htmlFor={`rv${k}`}>{l}</label><select id={`rv${k}`} className="input" value={r[k]} onChange={(e) => setR({ ...r, [k]: Number(e.target.value) })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {'★'.repeat(n)}</option>)}</select></div>)}</div>
      <div className="mt-3"><label className="label" htmlFor="rvc">Comments (optional)</label><textarea id="rvc" rows={3} className="input" value={comment} onChange={(e) => setComment(e.target.value)} /></div>
      <button className="btn-primary mt-4" onClick={submit}>Submit review</button>
    </section>
  );
}
