import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert } from '../components/ui';

interface Cat { id: string; slug: string; name: string; description: string; active: boolean; subcategories: { id: string; name: string; active: boolean }[] }
interface Policies { cancellation: string; refund: string; requiredDocuments: string[]; company: { kraPin?: string; address?: string; phone?: string; email?: string } }
const DOCS: [string, string][] = [['NATIONAL_ID', 'National ID or passport (either satisfies this)'], ['ACADEMIC_CERTIFICATE', 'Academic certificate'], ['PROFESSIONAL_CERTIFICATE', 'Professional certificate'], ['PROFESSIONAL_LICENCE', 'Professional licence'], ['EXPERIENCE_DOCUMENT', 'Experience document']];

export default function AdminConfig() {
  const { user } = useAuth(); const isSuper = user?.role === 'SUPER_ADMIN';
  const [cats, setCats] = useState<Cat[]>([]); const [pol, setPol] = useState<Policies | null>(null);
  const [error, setError] = useState(''); const [ok, setOk] = useState('');
  const [nc, setNc] = useState({ name: '', description: '' }); const [ns, setNs] = useState<Record<string, string>>({});
  const load = useCallback(() => { api.get<Cat[]>('/admin/catalogue').then(setCats).catch((e) => setError(e.message)); api.get<Policies>('/admin/policies').then(setPol).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (fn: () => Promise<unknown>, success: string) => { setError(''); setOk(''); try { await fn(); setOk(success); load(); } catch (e) { setError((e as Error).message); } };

  return (
    <div className="bg-mist py-8"><div className="container-x space-y-6">
      <h1 className="text-3xl font-extrabold">Services and settings</h1>
      {error && <Alert>{error}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}

      <section className="rounded-xl2 border border-line bg-white p-5"><h2 className="text-xl font-bold">Service catalogue</h2>
        <p className="mt-1 text-sm">What customers can choose when they submit a request. Deactivating hides a service from new requests; existing jobs are not affected. The marketing pages on the public site are written separately.</p>
        <div className="mt-4 space-y-4">{cats.map((c) => (
          <div key={c.id} className="rounded-lg border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold text-navy-900">{c.name} {!c.active && <span className="ml-2 rounded bg-mist px-1.5 py-0.5 text-xs">inactive</span>}</h3><p className="text-sm">{c.description}</p></div>
              <button className="btn-outline !py-1.5" onClick={() => act(() => api.patch(`/admin/catalogue/categories/${c.id}`, { active: !c.active }), c.active ? 'Category hidden from customers.' : 'Category visible again.')}>{c.active ? 'Deactivate' : 'Activate'}</button></div>
            <ul className="mt-2 flex flex-wrap gap-2">{c.subcategories.map((s) => <li key={s.id}><button title={s.active ? 'Click to deactivate' : 'Click to activate'} onClick={() => act(() => api.patch(`/admin/catalogue/subcategories/${s.id}`, { active: !s.active }), 'Service updated.')} className={`rounded-full px-3 py-1 text-sm font-semibold ${s.active ? 'bg-electric-100 text-navy-900' : 'bg-mist text-slate-500 line-through'}`}>{s.name}</button></li>)}</ul>
            <div className="mt-3 flex gap-2"><input aria-label={`New service in ${c.name}`} placeholder="Add a service" className="input !w-64 !py-1.5" value={ns[c.id] ?? ''} onChange={(e) => setNs({ ...ns, [c.id]: e.target.value })} /><button className="btn-outline !py-1.5" disabled={(ns[c.id] ?? '').trim().length < 2} onClick={() => act(async () => { await api.post(`/admin/catalogue/categories/${c.id}/subcategories`, { name: ns[c.id], active: true }); setNs({ ...ns, [c.id]: '' }); }, 'Service added.')}>Add</button></div>
          </div>))}</div>
        <div className="mt-5 grid gap-2 border-t border-line pt-4 sm:grid-cols-[1fr_2fr_auto]"><input aria-label="New category name" placeholder="New category name" className="input" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /><input aria-label="Description" placeholder="Short description" className="input" value={nc.description} onChange={(e) => setNc({ ...nc, description: e.target.value })} />
          <button className="btn-primary !py-2" disabled={nc.name.trim().length < 2 || nc.description.trim().length < 5} onClick={() => act(async () => { await api.post('/admin/catalogue/categories', { ...nc, active: true }); setNc({ name: '', description: '' }); }, 'Category added.')}>Add category</button></div>
      </section>

      {pol && (
        <section className="rounded-xl2 border border-line bg-white p-5"><h2 className="text-xl font-bold">Policies, verification and company details</h2>
          {!isSuper && <p className="mt-1 text-sm text-slate-500">Only a Super Admin can save changes here.</p>}
          <div className="mt-4 space-y-4">
            <div><label className="label" htmlFor="pc">Cancellation policy (shown to customers on their job page)</label><textarea id="pc" rows={3} className="input" value={pol.cancellation} onChange={(e) => setPol({ ...pol, cancellation: e.target.value })} /></div>
            <div><label className="label" htmlFor="pr">Refund policy</label><textarea id="pr" rows={3} className="input" value={pol.refund} onChange={(e) => setPol({ ...pol, refund: e.target.value })} /><p className="mt-1 text-xs text-slate-500">Write the wording with your lawyer. Nothing is published until you save text here.</p></div>
            <fieldset><legend className="label">Documents an engineer must upload before they can be verified</legend>
              <div className="grid gap-2 sm:grid-cols-2">{DOCS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-electric" checked={pol.requiredDocuments.includes(k)} onChange={(e) => setPol({ ...pol, requiredDocuments: e.target.checked ? [...pol.requiredDocuments, k] : pol.requiredDocuments.filter((x) => x !== k) })} />{l}</label>)}</div></fieldset>
            <div className="grid gap-3 sm:grid-cols-2">{([['kraPin', 'KRA PIN (printed on invoices)'], ['address', 'Business address'], ['phone', 'Business phone'], ['email', 'Business email']] as const).map(([k, l]) => <div key={k}><label className="label" htmlFor={`co${k}`}>{l}</label><input id={`co${k}`} className="input" value={pol.company[k] ?? ''} onChange={(e) => setPol({ ...pol, company: { ...pol.company, [k]: e.target.value } })} /></div>)}</div>
            <button className="btn-primary" disabled={!isSuper} onClick={() => act(() => api.put('/admin/policies', { cancellation: pol.cancellation, refund: pol.refund, requiredDocuments: pol.requiredDocuments, company: pol.company }), 'Saved.')}>Save</button>
          </div>
        </section>)}
      <p className="text-sm">Deposit and commission percentages live under <a className="font-semibold text-electric hover:underline" href="/admin/finance">Finance</a>.</p>
    </div></div>
  );
}
