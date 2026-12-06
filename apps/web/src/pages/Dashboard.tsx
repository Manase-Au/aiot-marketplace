import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText, Trash2 } from 'lucide-react';
import { DOCUMENT_TYPES } from '@aiot/shared';
import { api } from '../lib/api';
import { Me, useAuth } from '../lib/auth';
import { Alert, fmtDate } from '../components/ui';
import EngineerJobs from '../components/EngineerJobs';
import EngineerProfileForm from '../components/EngineerProfileForm';
import { JobSummary, Paged, jobStatusLabel, statusTone } from '../lib/jobs';

const label = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function VerificationBanners({ user }: { user: Me }) {
  const { reload } = useAuth();
  const [msg, setMsg] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const run = async (fn: () => Promise<unknown>, ok?: string) => { setMsg(''); try { await fn(); if (ok) setMsg(ok); } catch (e) { setMsg((e as Error).message); } };

  return (
    <div className="space-y-3">
      {!user.emailVerified && (
        <Alert kind="info">
          <div className="flex flex-wrap items-center gap-3">
            <span>Verify your email address. We sent a link to <strong>{user.email}</strong>.</span>
            <button className="font-semibold text-electric underline" onClick={() => run(() => api.post('/auth/resend-verification'), 'A new verification email is on its way.')}>Resend verification email</button>
          </div>
        </Alert>
      )}
      {!user.phoneVerified && (
        <Alert kind="info">
          <div className="flex flex-wrap items-center gap-3">
            <span>Verify your phone number ({user.phone}).</span>
            {!otpSent
              ? <button className="font-semibold text-electric underline" onClick={() => run(async () => { await api.post('/auth/phone/request-otp'); setOtpSent(true); }, 'We sent a 6-digit code by SMS.')}>Send code</button>
              : <span className="flex items-center gap-2">
                  <input aria-label="SMS code" inputMode="numeric" maxLength={6} className="input !w-32 !py-1.5" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                  <button className="font-semibold text-electric underline" disabled={code.length !== 6} onClick={() => run(async () => { await api.post('/auth/phone/verify', { code }); await reload(); }, 'Phone verified.')}>Confirm</button>
                </span>}
          </div>
        </Alert>
      )}
      {msg && <p className="text-sm" role="status">{msg}</p>}
    </div>
  );
}

function ChangePhone({ user }: { user: Me }) {
  const { reload } = useAuth();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => { setOpen(false); setStep('form'); setPhone(''); setPassword(''); setCode(''); setError(''); };
  const run = async (fn: () => Promise<void>) => { setError(''); setBusy(true); try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };

  return (
    <div className="rounded-xl2 border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Your phone number{user.role === 'ENGINEER' ? ' (M-Pesa payouts are sent here)' : ''}: <strong className="text-navy-900">{user.phone}</strong></p>
        {!open && <button className="btn-outline !py-2" onClick={() => { setMsg(''); setOpen(true); }}>Change number</button>}
      </div>
      {msg && <p className="mt-2 text-sm" role="status">{msg}</p>}
      {open && (
        <div className="mt-4 space-y-3">
          {error && <Alert>{error}</Alert>}
          {step === 'form' ? (
            <>
              <div>
                <label className="label" htmlFor="new-phone">New phone number (must be registered on M-Pesa)</label>
                <input id="new-phone" className="input" inputMode="tel" placeholder="0712 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="phone-password">Your account password</label>
                <input id="phone-password" type="password" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <button className="btn-primary !py-2" disabled={busy || !phone || !password} onClick={() => run(async () => { await api.post('/auth/phone/change/request', { phone, password }); setPassword(''); setStep('code'); })}>Send code to new number</button>
                <button className="btn-outline !py-2" onClick={close}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="label" htmlFor="phone-code">Enter the 6-digit code we sent to {phone}</label>
                <input id="phone-code" inputMode="numeric" maxLength={6} className="input !w-40" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </div>
              <div className="flex gap-2">
                <button className="btn-primary !py-2" disabled={busy || code.length !== 6} onClick={() => run(async () => { await api.post('/auth/phone/change/confirm', { code }); await reload(); close(); setMsg('Phone number updated.'); })}>Confirm number</button>
                <button className="btn-outline !py-2" onClick={close}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface EngineerOverview {
  id: string; status: string; reviewNote: string | null; county: string; subCounty: string; maxTravelKm: number; nationalIdLast4: string;
  specialisations: { slug: string; name: string }[];
  documents: { id: string; type: string; originalName: string; sizeBytes: number; createdAt: string }[];
}

const statusCopy: Record<string, { kind: 'info' | 'success' | 'error'; text: string }> = {
  PENDING_VERIFICATION: { kind: 'info', text: 'Pending verification. Upload your ID and certificates so an administrator can review your application.' },
  UNDER_REVIEW: { kind: 'info', text: 'Under review. An administrator is looking at your application. We will email you with the decision.' },
  VERIFIED: { kind: 'success', text: 'Verified. You can receive job assignments when jobs open in your area.' },
  REJECTED: { kind: 'error', text: 'Not approved yet.' },
  SUSPENDED: { kind: 'error', text: 'Your account is suspended. Contact A-IOT support.' },
  DEACTIVATED: { kind: 'error', text: 'Your account is deactivated.' },
};

function EngineerPanel() {
  const [data, setData] = useState<EngineerOverview | null>(null);
  const [type, setType] = useState<string>('NATIONAL_ID');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get<EngineerOverview>('/engineers/me').then(setData).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setBusy(true);
    try { const form = new FormData(); form.append('type', type); form.append('file', file); await api.upload('/engineers/me/documents', form); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (!data) return error ? <Alert>{error}</Alert> : <p>Loading...</p>;
  const s = statusCopy[data.status];
  return (
    <div className="space-y-8">
      {data.status === 'VERIFIED' && <EngineerJobs />}
      <Alert kind={s.kind}><strong>{label(data.status)}.</strong> {s.text}{data.status === 'REJECTED' && data.reviewNote ? ` Reason: ${data.reviewNote}` : ''}</Alert>
      <EngineerProfileForm onSaved={() => void load()} />
      <section className="rounded-xl2 border border-line p-6">
        <h2 className="text-xl font-bold">Your documents</h2>
        <p className="mt-1 text-sm">PDF, JPG or PNG, up to 10 MB each. Only you and A-IOT reviewers can open them.</p>
        {error && <div className="mt-4"><Alert>{error}</Alert></div>}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-64"><label className="label" htmlFor="doctype">Document type</label>
            <select id="doctype" className="input" value={type} onChange={(e) => setType(e.target.value)}>{DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></div>
          <label className={`btn-primary cursor-pointer ${busy ? 'opacity-60' : ''}`}>{busy ? 'Uploading...' : 'Choose file and upload'}
            <input type="file" accept="application/pdf,image/jpeg,image/png" className="sr-only" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
        </div>
        {data.documents.length === 0 ? <p className="mt-6 text-sm">No documents yet. Start with your ID or passport.</p> : (
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {data.documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3"><FileText size={20} className="shrink-0 text-electric" />
                  <div className="min-w-0"><p className="truncate font-semibold text-navy-900">{label(d.type)}</p><p className="truncate text-sm">{d.originalName} • {fmtDate(d.createdAt)}</p></div></div>
                <div className="flex shrink-0 gap-3">
                  <button aria-label="Download" className="text-electric" onClick={() => api.openFile(`/engineers/me/documents/${d.id}/download`).catch((e) => setError(e.message))}><Download size={18} /></button>
                  <button aria-label="Remove" className="text-red-700" onClick={async () => { await api.del(`/engineers/me/documents/${d.id}`); await load(); }}><Trash2 size={18} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rounded-xl2 border border-line p-6">
        <h2 className="text-xl font-bold">Your coverage</h2>
        <p className="mt-2 text-sm">{data.subCounty}, {data.county} • up to {data.maxTravelKm} km • ID ending {data.nationalIdLast4}</p>
        <ul className="mt-4 flex flex-wrap gap-2">{data.specialisations.map((x) => <li key={x.slug} className="rounded-full bg-electric-100 px-3 py-1 text-sm font-semibold text-navy-900">{x.name}</li>)}</ul>
      </section>
    </div>
  );
}


const PAYMENT_WAIT = ['AWAITING_DEPOSIT', 'AWAITING_FINAL_PAYMENT'];
const DONE = ['CLOSED', 'PAYMENT_COMPLETED', 'WORK_COMPLETED'];
const OVER = ['CLOSED', 'CANCELLED', 'REFUNDED'];

function ClientJobs() {
  const [data, setData] = useState<Paged<JobSummary> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get<Paged<JobSummary>>('/jobs?pageSize=50').then(setData).catch((e) => setError(e.message)); }, []);
  const items = data?.items ?? [];
  const stats: [string, number][] = [
    ['Active jobs', items.filter((j) => !OVER.includes(j.status) && !DONE.includes(j.status)).length],
    ['Awaiting payment', items.filter((j) => PAYMENT_WAIT.includes(j.status)).length],
    ['Completed jobs', items.filter((j) => DONE.includes(j.status)).length],
  ];
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl2 border border-line bg-white p-6">
        <div><h2 className="text-xl font-bold">Service requests</h2><p className="mt-1 text-sm">Describe a problem and we will send a quotation.</p></div>
        <Link to="/jobs/new" className="btn-primary">New service request</Link>
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">{stats.map(([t, n]) => <div key={t} className="rounded-xl2 border border-line bg-white p-4"><dt className="text-sm">{t}</dt><dd className="font-display text-2xl font-bold text-navy-900">{n}</dd></div>)}</dl>
      {error && <Alert>{error}</Alert>}
      {data && items.length === 0 && <p className="rounded-xl2 border border-line bg-white p-6 text-sm">You have not made a request yet. Start with the button above.</p>}
      {items.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl2 border border-line bg-white">
          {items.map((j) => (
            <li key={j.id}><Link to={`/jobs/${j.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-mist">
              <div><p className="font-semibold text-navy-900">{j.title}</p><p className="text-sm">{j.reference} • {j.subcategory.name} • {fmtDate(j.createdAt)}</p></div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusTone(j.status)}`}>{jobStatusLabel(j.status)}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  if (!user) return null;
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  return (
    <div className="bg-mist py-10">
      <div className="container-x max-w-4xl space-y-8">
        <div>
          <h1 className="text-3xl font-extrabold">Welcome, {user.fullName.split(' ')[0]}</h1>
          <p className="mt-1">{user.client?.companyName ? `${user.client.companyName} • ` : ''}{user.email}</p>
        </div>
        <VerificationBanners user={user} />
        <ChangePhone user={user} />
        {user.role === 'ENGINEER' && <EngineerPanel />}
        {user.role === 'CLIENT' && <ClientJobs />}
        {isAdmin && <div className="flex flex-wrap gap-3"><Link to="/admin" className="btn-primary">Open the admin dashboard</Link><Link to="/admin/finance" className="btn-outline">Finance</Link><Link to="/admin/engineers" className="btn-outline">Review engineer applications</Link></div>}
      </div>
    </div>
  );
}
