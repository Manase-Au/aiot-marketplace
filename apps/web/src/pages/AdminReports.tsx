import { useState } from 'react';
import { REPORT_TYPES } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert } from '../components/ui';

interface Table { title: string; subtitle: string; columns: string[]; rows: string[][]; right: number[] }
const NAMES: Record<string, string> = { transactions: 'Transactions', commissions: 'Commissions', 'engineer-earnings': 'Engineer earnings', payouts: 'Payouts', refunds: 'Refunds', 'monthly-revenue': 'Monthly revenue', 'daily-summary': 'Daily summary', reconciliation: 'Payment reconciliation' };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
const daysAgo = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date(Date.now() - n * 86_400_000));

export default function AdminReports() {
  const [type, setType] = useState<string>('transactions'); const [from, setFrom] = useState(daysAgo(29)); const [to, setTo] = useState(today());
  const [t, setT] = useState<Table | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const qs = (format: string) => new URLSearchParams({ type, format, ...(type === 'reconciliation' ? {} : { from, to }) }).toString();
  const preview = async () => { setError(''); setBusy(true); try { setT(await api.get<Table>(`/admin/reports?${qs('json')}`)); } catch (e) { setError((e as Error).message); setT(null); } finally { setBusy(false); } };
  const dl = async (format: 'csv' | 'pdf') => { setError(''); try { await api.download(`/admin/reports?${qs(format)}`, `aiot-${type}-${to}.${format}`); } catch (e) { setError((e as Error).message); } };

  return (
    <div className="bg-mist py-8"><div className="container-x space-y-5">
      <h1 className="text-3xl font-extrabold">Reports</h1>
      <div className="grid gap-3 rounded-xl2 border border-line bg-white p-5 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_auto]">
        <div><label className="label" htmlFor="rt">Report</label><select id="rt" className="input" value={type} onChange={(e) => { setType(e.target.value); setT(null); }}>{REPORT_TYPES.map((r) => <option key={r} value={r}>{NAMES[r]}</option>)}</select></div>
        <div><label className="label" htmlFor="rf">From</label><input id="rf" type="date" className="input" value={from} disabled={type === 'reconciliation'} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="rto">To</label><input id="rto" type="date" className="input" value={to} disabled={type === 'reconciliation'} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="flex items-end gap-2"><button className="btn-primary !py-2.5" disabled={busy} onClick={preview}>{busy ? 'Running...' : 'Run'}</button></div>
      </div>
      <div className="flex flex-wrap gap-2"><button className="btn-outline !py-2" onClick={() => dl('csv')}>Download CSV</button><button className="btn-outline !py-2" onClick={() => dl('pdf')}>Download PDF</button><span className="self-center text-xs text-slate-500">Exports are recorded in the audit log. Dates are East Africa Time; amounts are in KSh.</span></div>
      {error && <Alert>{error}</Alert>}
      {t && (
        <section className="rounded-xl2 border border-line bg-white p-5"><h2 className="text-xl font-bold">{t.title}</h2><p className="text-sm">{t.subtitle}</p>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="border-b border-line text-navy-900"><tr>{t.columns.map((c, i) => <th key={c} className={`p-2 ${t.right.includes(i) ? 'text-right' : ''}`}>{c}</th>)}</tr></thead>
            <tbody>{t.rows.length === 0 && <tr><td colSpan={t.columns.length} className="p-6 text-center">No records in this period.</td></tr>}
              {t.rows.map((r, n) => <tr key={n} className="border-b border-line last:border-0">{r.map((c, i) => <td key={i} className={`p-2 ${t.right.includes(i) ? 'text-right' : ''} ${c === 'INVESTIGATE' ? 'font-bold text-red-700' : c === 'OK' ? 'font-semibold text-emerald-800' : ''}`}>{c}</td>)}</tr>)}</tbody></table></div>
        </section>)}
    </div></div>
  );
}
