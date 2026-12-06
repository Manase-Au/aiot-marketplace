import { Fragment, useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';

interface Item { id: string; action: string; entityType: string; entityId: string | null; ip: string | null; createdAt: string; metadata: unknown; actor: { fullName: string; email: string } | null }

export default function AdminAudit() {
  const [action, setAction] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; items: Item[] } | null>(null); const [error, setError] = useState(''); const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => { api.get<{ total: number; items: Item[] }>(`/admin/audit?${new URLSearchParams({ page: String(page), ...(action ? { action } : {}) })}`).then(setData).catch((e) => setError(e.message)); }, [action, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  return (
    <div className="bg-mist py-8"><div className="container-x space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-3xl font-extrabold">Audit log</h1><p className="mt-1">{data?.total ?? 0} entries. Entries cannot be edited or deleted from the application.</p></div>
        <input aria-label="Filter by action prefix" placeholder="Filter, e.g. refund, payout, admin" className="input !w-72" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} /></div>
      {error && <Alert>{error}</Alert>}
      <div className="overflow-x-auto rounded-xl2 border border-line bg-white"><table className="w-full min-w-[680px] text-left text-sm"><thead className="border-b border-line text-navy-900"><tr><th className="p-3">When</th><th className="p-3">Who</th><th className="p-3">Action</th><th className="p-3">Record</th><th className="p-3">IP</th></tr></thead>
        <tbody>{data?.items.map((i) => (<Fragment key={i.id}>
          <tr className="cursor-pointer border-b border-line hover:bg-mist" onClick={() => setOpen(open === i.id ? null : i.id)}><td className="p-3">{fmtDate(i.createdAt)}</td><td className="p-3">{i.actor?.fullName ?? 'System'}</td><td className="p-3 font-semibold text-navy-900">{i.action}</td><td className="p-3">{i.entityType}</td><td className="p-3">{i.ip ?? ''}</td></tr>
          {open === i.id && <tr className="border-b border-line bg-mist"><td colSpan={5} className="p-3"><pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify({ entityId: i.entityId, metadata: i.metadata }, null, 2)}</pre></td></tr>}</Fragment>))}</tbody></table></div>
      <div className="flex items-center justify-between"><button className="btn-outline !py-2" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span className="text-sm">Page {page}</span><button className="btn-outline !py-2" disabled={!data || page * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</button></div>
    </div></div>
  );
}
