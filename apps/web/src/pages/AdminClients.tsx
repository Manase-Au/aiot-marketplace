import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';
import { jobStatusLabel, ksh, statusTone } from '../lib/jobs';

interface Row { id: string; fullName: string; email: string; phone: string; status: string; createdAt: string; lastLoginAt: string | null; clientProfile: { accountType: string; corporateAccount: { companyName: string } | null } | null; _count: { jobs: number } }
interface Detail { id: string; fullName: string; email: string; phone: string; status: string; emailVerifiedAt: string | null; phoneVerifiedAt: string | null; createdAt: string; lastLoginAt: string | null; clientProfile: { accountType: string; corporateAccount: { companyName: string; kraPin: string | null; registrationNumber: string | null } | null } | null;
  jobs: { id: string; reference: string; title: string; status: string; createdAt: string }[]; payments: { count: number; totalMinor: string }; disputes: number; recentLogins: { success: boolean; reason: string | null; ip: string | null; createdAt: string }[] }

export default function AdminClients() {
  const [f, setF] = useState({ q: '', accountType: '', status: '' });
  const [rows, setRows] = useState<Row[]>([]); const [total, setTotal] = useState(0);
  const [d, setD] = useState<Detail | null>(null); const [note, setNote] = useState('');
  const [error, setError] = useState(''); const [ok, setOk] = useState('');
  const load = useCallback(async () => {
    try { const r = await api.get<{ items: Row[]; total: number }>(`/admin/clients?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`); setRows(r.items); setTotal(r.total); } catch (e) { setError((e as Error).message); }
  }, [f]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  const open = async (id: string) => { setError(''); setOk(''); setNote(''); try { setD(await api.get<Detail>(`/admin/clients/${id}`)); } catch (e) { setError((e as Error).message); } };
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const toggle = async () => {
    if (!d) return; setError(''); setOk('');
    try { const to = d.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'; await api.post(`/admin/users/${d.id}/status`, { status: to, note }); setOk(to === 'SUSPENDED' ? 'Account suspended and signed out.' : 'Account reactivated.'); await load(); await open(d.id); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="bg-mist py-8"><div className="container-x space-y-5">
      <div><h1 className="text-3xl font-extrabold">Customers</h1><p className="mt-1">{total} customer{total === 1 ? '' : 's'}</p></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <input aria-label="Search" placeholder="Search name, email, phone or company" className="input" value={f.q} onChange={set('q')} />
        <select aria-label="Account type" className="input" value={f.accountType} onChange={set('accountType')}><option value="">Individual and business</option><option value="INDIVIDUAL">Individual</option><option value="BUSINESS">Business</option></select>
        <select aria-label="Status" className="input" value={f.status} onChange={set('status')}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option></select>
      </div>
      {error && <Alert>{error}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}
      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="overflow-x-auto rounded-xl2 border border-line bg-white"><table className="w-full min-w-[520px] text-left text-sm">
          <thead className="border-b border-line text-navy-900"><tr><th className="p-3">Customer</th><th className="p-3">Type</th><th className="p-3">Jobs</th><th className="p-3">Status</th></tr></thead>
          <tbody>{rows.length === 0 && <tr><td colSpan={4} className="p-6 text-center">No customers match.</td></tr>}
            {rows.map((r) => <tr key={r.id} onClick={() => open(r.id)} className={`cursor-pointer border-b border-line last:border-0 hover:bg-mist ${d?.id === r.id ? 'bg-electric-100' : ''}`}>
              <td className="p-3"><button className="text-left font-semibold text-navy-900">{r.clientProfile?.corporateAccount?.companyName ?? r.fullName}</button><div className="text-xs">{r.email}</div></td>
              <td className="p-3">{r.clientProfile?.accountType === 'BUSINESS' ? 'Business' : 'Individual'}</td><td className="p-3">{r._count.jobs}</td><td className="p-3">{r.status === 'ACTIVE' ? 'Active' : <span className="font-semibold text-red-800">Suspended</span>}</td></tr>)}</tbody></table></div>
        <aside className="rounded-xl2 border border-line bg-white p-6">
          {!d ? <p>Select a customer to see their account.</p> : (
            <div className="space-y-4">
              <div><h2 className="text-xl font-bold">{d.clientProfile?.corporateAccount?.companyName ?? d.fullName}</h2><p className="text-sm">{d.fullName} • {d.email} • {d.phone}</p></div>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm"><dt>Joined</dt><dd>{fmtDate(d.createdAt)}</dd><dt>Last sign-in</dt><dd>{d.lastLoginAt ? fmtDate(d.lastLoginAt) : 'Never'}</dd><dt>Verified</dt><dd>email {d.emailVerifiedAt ? 'yes' : 'no'}, phone {d.phoneVerifiedAt ? 'yes' : 'no'}</dd>
                <dt>Paid so far</dt><dd>{ksh(d.payments.totalMinor)} in {d.payments.count} payment{d.payments.count === 1 ? '' : 's'}</dd><dt>Disputes opened</dt><dd>{d.disputes}</dd>
                {d.clientProfile?.corporateAccount && <><dt>KRA PIN</dt><dd>{d.clientProfile.corporateAccount.kraPin ?? 'not provided'}</dd></>}</dl>
              <div><h3 className="text-sm font-bold">Jobs</h3>{d.jobs.length === 0 ? <p className="text-sm">None yet.</p> : <ul className="mt-1 divide-y divide-line text-sm">{d.jobs.map((j) => <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><Link className="font-semibold text-electric hover:underline" to={`/admin/jobs/${j.id}`}>{j.reference}</Link><span className="truncate">{j.title}</span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusTone(j.status)}`}>{jobStatusLabel(j.status)}</span></li>)}</ul>}</div>
              <div><h3 className="text-sm font-bold">Recent sign-ins</h3><ul className="text-xs">{d.recentLogins.map((l, i) => <li key={i}>{fmtDate(l.createdAt)} • {l.success ? 'ok' : `failed (${l.reason ?? ''})`} • {l.ip ?? ''}</li>)}</ul></div>
              <div className="border-t border-line pt-4"><label className="label" htmlFor="why">{d.status === 'ACTIVE' ? 'Reason for suspending' : 'Reason for reactivating'}</label><input id="why" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
                <button className={`mt-3 ${d.status === 'ACTIVE' ? 'btn-outline !text-red-700' : 'btn-primary'} !py-2`} disabled={note.trim().length < 5} onClick={toggle}>{d.status === 'ACTIVE' ? 'Suspend account' : 'Reactivate account'}</button>
                <p className="mt-2 text-xs text-slate-500">Suspending signs the customer out everywhere and emails them the reason.</p></div>
            </div>)}
        </aside>
      </div>
    </div></div>
  );
}
