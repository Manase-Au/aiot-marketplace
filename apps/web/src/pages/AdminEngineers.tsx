import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { ENGINEER_STATUSES, ENGINEER_STATUS_TRANSITIONS, EngineerStatus } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, fmtDate } from '../components/ui';

const label = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

interface Row { id: string; status: EngineerStatus; fullName: string; email: string; phone: string; emailVerified: boolean; county: string; subCounty: string; yearsExperience: number; documentCount: number; specialisations: string[]; appliedAt: string }
interface Detail extends Row { performance?: { rating: { overall: number | null }; reviews: number; completedJobs: number; netMinor: string; assignments: { status: string; count: number }[] }; nationalIdNumber: string; residentialLocation: string; highestQualification: string; institution: string; previousEmployment?: string; references: { name: string; phone: string; relationship?: string }[]; qualifications: { id: string; title: string; institution?: string; year?: number }[]; licences: { id: string; body: string; licenceNumber: string }[]; documents: { id: string; type: string; originalName: string; sizeBytes: number; scanStatus: string; createdAt: string }[] }

export default function AdminEngineers() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<string>(params.get('status') ?? '');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const params = new URLSearchParams({ pageSize: '50', ...(status ? { status } : {}), ...(q ? { q } : {}) });
      const r = await api.get<{ items: Row[]; total: number }>(`/admin/engineers?${params}`);
      setRows(r.items); setTotal(r.total);
    } catch (e) { setError((e as Error).message); }
  }, [status, q]);
  useEffect(() => { void load(); }, [load]);

  const open = async (id: string) => {
    setError(''); setOk(''); setNote('');
    try { setDetail(await api.get<Detail>(`/admin/engineers/${id}`)); } catch (e) { setError((e as Error).message); }
  };

  const change = async (to: EngineerStatus) => {
    if (!detail) return;
    setError(''); setOk('');
    try {
      await api.patch(`/admin/engineers/${detail.id}/status`, { status: to, note: note || undefined });
      setOk(`Status changed to ${label(to).toLowerCase()}.`);
      await load(); await open(detail.id);
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="bg-mist py-10">
      <div className="container-x space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><Link to="/admin/jobs" className="text-sm font-semibold text-electric hover:underline">Service requests</Link><h1 className="text-3xl font-extrabold">Engineer applications</h1><p className="mt-1">{total} engineer{total === 1 ? '' : 's'}{status ? ` • ${label(status).toLowerCase()}` : ''}</p></div>
          <div className="flex flex-wrap gap-3">
            <input aria-label="Search by name or email" placeholder="Search name or email" className="input !w-56" value={q} onChange={(e) => setQ(e.target.value)} />
            <select aria-label="Filter by status" className="input !w-52" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>{ENGINEER_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
          </div>
        </div>
        {error && <Alert>{error}</Alert>}
        {ok && <Alert kind="success">{ok}</Alert>}
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="overflow-x-auto rounded-xl2 border border-line bg-white">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-line text-navy-900"><tr><th className="p-3">Engineer</th><th className="p-3">Area</th><th className="p-3">Docs</th><th className="p-3">Status</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={4} className="p-6 text-center">No engineers match these filters.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id} className={`cursor-pointer border-b border-line last:border-0 hover:bg-mist ${detail?.id === r.id ? 'bg-electric-100' : ''}`} onClick={() => open(r.id)}>
                    <td className="p-3"><button className="text-left font-semibold text-navy-900">{r.fullName}</button><div className="text-xs">{r.email}</div></td>
                    <td className="p-3">{r.subCounty}, {r.county}</td><td className="p-3">{r.documentCount}</td><td className="p-3">{label(r.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <aside className="rounded-xl2 border border-line bg-white p-6">
            {!detail ? <p>Select an engineer to review their application.</p> : (
              <div className="space-y-5">
                <div><h2 className="text-xl font-bold">{detail.fullName}</h2><p className="text-sm">{label(detail.status)} • applied {fmtDate(detail.appliedAt)}</p></div>
                <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-sm">
                  <dt>Email</dt><dd>{detail.email}{!detail.emailVerified && ' (not verified)'}</dd>
                  <dt>Phone</dt><dd>{detail.phone}</dd>
                  <dt>ID / passport</dt><dd className="font-mono text-navy-900">{detail.nationalIdNumber}</dd>
                  <dt>Residence</dt><dd>{detail.residentialLocation}</dd>
                  <dt>Qualification</dt><dd>{detail.highestQualification}, {detail.institution}</dd>
                  <dt>Experience</dt><dd>{detail.yearsExperience} years</dd>
                  <dt>Specialisations</dt><dd>{detail.specialisations.join(', ')}</dd>
                  {detail.performance && <><dt>Performance</dt><dd>{detail.performance.reviews ? `${(detail.performance.rating.overall ?? 0).toFixed(1)}/5 from ${detail.performance.reviews} reviews` : 'No reviews yet'} • {detail.performance.completedJobs} settled job{detail.performance.completedJobs === 1 ? '' : 's'}{detail.performance.assignments.length ? ` • offers: ${detail.performance.assignments.map((a) => `${a.count} ${a.status.toLowerCase()}`).join(', ')}` : ''}</dd></>}
                </dl>
                {detail.qualifications.length > 0 && <div><h3 className="text-sm font-bold">Certifications</h3><ul className="text-sm">{detail.qualifications.map((c) => <li key={c.id}>{c.title}{c.institution ? `, ${c.institution}` : ''}{c.year ? ` (${c.year})` : ''}</li>)}</ul></div>}
                {detail.licences.length > 0 && <div><h3 className="text-sm font-bold">Licences</h3><ul className="text-sm">{detail.licences.map((l) => <li key={l.id}>{l.body}: {l.licenceNumber}</li>)}</ul></div>}
                <div>
                  <h3 className="text-sm font-bold">Documents</h3>
                  {detail.documents.length === 0 ? <p className="text-sm">None uploaded.</p> : (
                    <ul className="mt-1 divide-y divide-line text-sm">{detail.documents.map((d) => (
                      <li key={d.id} className="flex items-center justify-between py-2"><span>{label(d.type)} <span className="text-xs">({d.scanStatus === 'NOT_SCANNED' ? 'not virus-scanned' : d.scanStatus.toLowerCase()})</span></span>
                        <button aria-label={`Open ${label(d.type)}`} className="text-electric" onClick={() => api.openFile(`/admin/engineers/${detail.id}/documents/${d.id}/download`).catch((e) => setError(e.message))}><Download size={17} /></button></li>
                    ))}</ul>
                  )}
                </div>
                <div className="border-t border-line pt-4">
                  <label className="label" htmlFor="note">Decision note (required to reject or suspend)</label>
                  <textarea id="note" rows={2} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ENGINEER_STATUS_TRANSITIONS[detail.status].length === 0 && <p className="text-sm">No further status changes are possible.</p>}
                    {ENGINEER_STATUS_TRANSITIONS[detail.status].map((to) => (
                      <button key={to} className={to === 'VERIFIED' ? 'btn-primary !py-2' : to === 'REJECTED' || to === 'SUSPENDED' || to === 'DEACTIVATED' ? 'btn-outline !py-2 !text-red-700' : 'btn-outline !py-2'} onClick={() => change(to)}>
                        {to === 'VERIFIED' ? 'Approve' : to === 'UNDER_REVIEW' ? 'Start review' : label(to)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
