import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { COUNTIES, JOB_STATUSES } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';
import { JobSummary, Paged, jobStatusLabel, statusTone } from '../lib/jobs';
import { serviceCategories } from '../lib/services';

type Row = JobSummary & { client: { fullName: string }; subcategory: { name: string; category: { name: string; slug: string } } };

export default function AdminJobs() {
  const [f, setF] = useState({ q: '', status: '', county: '', category: '' });
  const [data, setData] = useState<Paged<Row> | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setData(await api.get<Paged<Row>>(`/admin/jobs?${new URLSearchParams({ pageSize: '50', ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) })}`)); }
    catch (e) { setError((e as Error).message); }
  }, [f]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="bg-mist py-10">
      <div className="container-x space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><h1 className="text-3xl font-extrabold">Service requests</h1><p className="mt-1">{data ? `${data.total} job${data.total === 1 ? '' : 's'}` : ''}</p></div>
          <div className="flex gap-2"><Link to="/admin/finance" className="btn-outline !py-2">Finance</Link><Link to="/admin/engineers" className="btn-outline !py-2">Engineer applications</Link></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input aria-label="Search by reference or title" placeholder="Search reference or title" className="input" value={f.q} onChange={set('q')} />
          <select aria-label="Status" className="input" value={f.status} onChange={set('status')}><option value="">All statuses</option>{JOB_STATUSES.map((s) => <option key={s} value={s}>{jobStatusLabel(s)}</option>)}</select>
          <select aria-label="Service category" className="input" value={f.category} onChange={set('category')}><option value="">All categories</option>{serviceCategories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
          <select aria-label="County" className="input" value={f.county} onChange={set('county')}><option value="">All counties</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="overflow-x-auto rounded-xl2 border border-line bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line text-navy-900"><tr><th className="p-3">Reference</th><th className="p-3">Job</th><th className="p-3">Client</th><th className="p-3">Area</th><th className="p-3">Status</th><th className="p-3">Submitted</th></tr></thead>
            <tbody>
              {data?.items.length === 0 && <tr><td colSpan={6} className="p-6 text-center">No jobs match these filters.</td></tr>}
              {data?.items.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-mist">
                  <td className="p-3 font-semibold"><Link className="text-electric hover:underline" to={`/admin/jobs/${r.id}`}>{r.reference}</Link>{r.isUrgent && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-800">Urgent</span>}</td>
                  <td className="p-3">{r.title}<div className="text-xs">{r.subcategory.category.name}</div></td>
                  <td className="p-3">{r.client.fullName}</td><td className="p-3">{r.subCounty}, {r.county}</td>
                  <td className="p-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(r.status)}`}>{jobStatusLabel(r.status)}</span></td>
                  <td className="p-3">{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
