import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';
import { jobStatusLabel, ksh } from '../lib/jobs';

interface Dash {
  clients: { total: number; individual: number; corporate: number }; engineers: { total: number; verified: number; pending: number; suspended: number };
  jobs: { total: number; active: number; completed: number; cancelled: number; disputed: number; byStatus: { status: string; count: number }[] };
  money: { transactionValueMinor: string; paymentsCount: number; commissionMinor: string; engineerPayableMinor: string; refundedMinor: string };
  attention: { openDisputes: number; pendingApplications: number; paymentsNeedingAttention: number };
  monthly: { month: string; paymentsMinor: string; commissionMinor: string; jobs: number }[];
  recent: { id: string; action: string; entityType: string; createdAt: string; actor: { fullName: string } | null }[];
}
const kes = (minor: string) => Number(BigInt(minor) / 100n);
const fmt = (n: number) => `KSh ${n.toLocaleString('en-KE')}`;

function Stat({ label, value, sub, to }: { label: string; value: string | number; sub?: string; to?: string }) {
  const inner = <><dt className="text-sm">{label}</dt><dd className="font-display text-2xl font-bold text-navy-900">{value}</dd>{sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}</>;
  return to ? <Link to={to} className="block rounded-xl2 border border-line bg-white p-4 hover:border-electric">{inner}</Link> : <div className="rounded-xl2 border border-line bg-white p-4">{inner}</div>;
}

export default function AdminDashboard() {
  const [d, setD] = useState<Dash | null>(null); const [error, setError] = useState('');
  useEffect(() => { api.get<Dash>('/admin/dashboard').then(setD).catch((e) => setError(e.message)); }, []);
  if (error) return <div className="container-x py-10"><Alert>{error}</Alert></div>;
  if (!d) return <div className="container-x py-10">Loading...</div>;
  const money = d.monthly.map((m) => ({ month: m.month, 'Payments received': kes(m.paymentsMinor), 'A-IOT commission': kes(m.commissionMinor) }));
  const jobs = d.monthly.map((m) => ({ month: m.month, 'Requests submitted': m.jobs }));
  const status = [...d.jobs.byStatus].sort((a, b) => b.count - a.count).map((s) => ({ status: jobStatusLabel(s.status), Jobs: s.count }));
  const todo = [
    d.attention.pendingApplications > 0 && { to: '/admin/engineers?status=PENDING_VERIFICATION', text: `${d.attention.pendingApplications} engineer application${d.attention.pendingApplications === 1 ? '' : 's'} to review` },
    d.attention.openDisputes > 0 && { to: '/admin/disputes', text: `${d.attention.openDisputes} open dispute${d.attention.openDisputes === 1 ? '' : 's'}` },
    d.attention.paymentsNeedingAttention > 0 && { to: '/admin/finance', text: `${d.attention.paymentsNeedingAttention} payment${d.attention.paymentsNeedingAttention === 1 ? '' : 's'} need attention` },
  ].filter(Boolean) as { to: string; text: string }[];

  return (
    <div className="bg-mist py-8">
      <div className="container-x space-y-6">
        <h1 className="text-3xl font-extrabold">Dashboard</h1>
        {todo.length > 0 && <ul className="flex flex-wrap gap-2">{todo.map((t) => <li key={t.text}><Link to={t.to} className="inline-block rounded-full bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100">{t.text}</Link></li>)}</ul>}

        <section aria-label="Customers and engineers"><dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Customers" value={d.clients.total} sub={`${d.clients.individual} individual, ${d.clients.corporate} business`} to="/admin/clients" />
          <Stat label="Engineers" value={d.engineers.total} sub={`${d.engineers.verified} verified, ${d.engineers.pending} pending, ${d.engineers.suspended} suspended`} to="/admin/engineers" />
          <Stat label="Active jobs" value={d.jobs.active} sub={`${d.jobs.total} in total`} to="/admin/jobs" />
          <Stat label="Completed / cancelled / disputed" value={`${d.jobs.completed} / ${d.jobs.cancelled} / ${d.jobs.disputed}`} />
        </dl></section>

        <section aria-label="Money"><dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Transaction value" value={ksh(d.money.transactionValueMinor)} sub={`${d.money.paymentsCount} confirmed payments`} to="/admin/finance" />
          <Stat label="A-IOT commission" value={ksh(d.money.commissionMinor)} />
          <Stat label="Owed to engineers" value={ksh(d.money.engineerPayableMinor)} />
          <Stat label="Refunded" value={ksh(d.money.refundedMinor)} />
        </dl></section>

        <div className="grid gap-4 lg:grid-cols-2">
          <figure className="rounded-xl2 border border-line bg-white p-4"><figcaption className="mb-2 font-bold text-navy-900">Payments and commission, last 6 months</figcaption>
            <div className="h-64"><ResponsiveContainer><BarChart data={money}><CartesianGrid strokeDasharray="3 3" stroke="#DCE3EF" /><XAxis dataKey="month" /><YAxis tickFormatter={(v) => (v >= 1000 ? `${v / 1000}k` : v)} /><Tooltip formatter={(v: number) => fmt(v)} /><Legend />
              <Bar dataKey="Payments received" fill="#1F5BFF" /><Bar dataKey="A-IOT commission" fill="#18C6E6" /></BarChart></ResponsiveContainer></div></figure>
          <figure className="rounded-xl2 border border-line bg-white p-4"><figcaption className="mb-2 font-bold text-navy-900">Requests submitted per month</figcaption>
            <div className="h-64"><ResponsiveContainer><LineChart data={jobs}><CartesianGrid strokeDasharray="3 3" stroke="#DCE3EF" /><XAxis dataKey="month" /><YAxis allowDecimals={false} /><Tooltip /><Line type="monotone" dataKey="Requests submitted" stroke="#0A1A3F" strokeWidth={2} dot /></LineChart></ResponsiveContainer></div></figure>
        </div>
        <figure className="rounded-xl2 border border-line bg-white p-4"><figcaption className="mb-2 font-bold text-navy-900">Jobs by status</figcaption>
          <div className="h-72"><ResponsiveContainer><BarChart data={status} layout="vertical" margin={{ left: 40 }}><CartesianGrid strokeDasharray="3 3" stroke="#DCE3EF" /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="status" width={190} /><Tooltip /><Bar dataKey="Jobs" fill="#1F5BFF" /></BarChart></ResponsiveContainer></div></figure>

        <section className="rounded-xl2 border border-line bg-white p-5"><h2 className="text-lg font-bold">Recent activity</h2>
          <ul className="mt-3 divide-y divide-line text-sm">{d.recent.length === 0 && <li className="py-2">Nothing yet.</li>}{d.recent.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2"><span><strong className="text-navy-900">{r.actor?.fullName ?? 'System'}</strong> • {r.action.replace(/[._]/g, ' ')}</span><span>{fmtDate(r.createdAt)}</span></li>)}</ul></section>
      </div>
    </div>
  );
}
