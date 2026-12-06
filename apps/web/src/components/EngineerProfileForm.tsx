import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { COUNTIES, SPECIALISATIONS } from '@aiot/shared';
import { ApiError, api } from '../lib/api';
import { Alert } from './ui';

interface Ref { name: string; phone: string; relationship: string }
interface Cert { title: string; institution: string; year: string }
interface Lic { body: string; licenceNumber: string }

interface ProfileData {
  status: string; fullName: string; email: string; phone: string; nationalIdLast4: string;
  residentialLocation: string; emergencyContactName: string; emergencyContactPhone: string;
  highestQualification: string; institution: string; yearsExperience: number; previousEmployment: string;
  references: { name: string; phone: string; relationship?: string }[];
  certifications: { title: string; institution: string; year: number | null }[];
  licences: Lic[]; specialisations: string[];
  county: string; subCounty: string; preferredLocations: string[]; maxTravelKm: number; availabilityNote: string;
}

interface Form {
  residentialLocation: string; emergencyContactName: string; emergencyContactPhone: string;
  highestQualification: string; institution: string; yearsExperience: string; previousEmployment: string;
  references: Ref[]; certifications: Cert[]; licences: Lic[]; specialisations: string[];
  county: string; subCounty: string; preferredLocations: string; maxTravelKm: string; availabilityNote: string;
}

const toForm = (d: ProfileData): Form => ({
  residentialLocation: d.residentialLocation, emergencyContactName: d.emergencyContactName, emergencyContactPhone: d.emergencyContactPhone,
  highestQualification: d.highestQualification, institution: d.institution, yearsExperience: String(d.yearsExperience), previousEmployment: d.previousEmployment,
  references: d.references.map((r) => ({ name: r.name, phone: r.phone, relationship: r.relationship ?? '' })),
  certifications: d.certifications.map((c) => ({ title: c.title, institution: c.institution, year: c.year ? String(c.year) : '' })),
  licences: d.licences.map((l) => ({ ...l })), specialisations: [...d.specialisations],
  county: d.county, subCounty: d.subCounty, preferredLocations: d.preferredLocations.join(', '), maxTravelKm: String(d.maxTravelKm), availabilityNote: d.availabilityNote,
});

const low = (v: string) => v.trim().toLowerCase();
/** Same idea as the server: the details an administrator vetted. */
const vettedSignature = (f: Form) => JSON.stringify({
  s: [...f.specialisations].sort(), q: low(f.highestQualification), i: low(f.institution),
  c: f.certifications.map((c) => `${low(c.title)}|${low(c.institution)}|${c.year.trim()}`).sort(),
  l: f.licences.map((l) => `${low(l.body)}|${low(l.licenceNumber)}`).sort(),
});

const errorText = (e: unknown) => {
  if (e instanceof ApiError && e.errors?.length) return e.errors.map((x) => x.message).join(' ');
  return (e as Error).message;
};

export default function EngineerProfileForm({ onSaved }: { onSaved?: () => void }) {
  const [data, setData] = useState<ProfileData | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = async () => {
    try { const d = await api.get<ProfileData>('/engineers/me/profile'); setData(d); setForm(toForm(d)); }
    catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void load(); }, []);

  if (!data || !form) return error ? <Alert>{error}</Alert> : null;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const text = (k: 'residentialLocation' | 'emergencyContactName' | 'emergencyContactPhone' | 'highestQualification' | 'institution' | 'yearsExperience' | 'subCounty' | 'preferredLocations' | 'maxTravelKm') => (
    { value: form[k], onChange: (e: { target: { value: string } }) => set(k, e.target.value) }
  );
  const editable = data.status !== 'SUSPENDED' && data.status !== 'DEACTIVATED';
  const vettedChanged = vettedSignature(form) !== vettedSignature(toForm(data));
  const reviewWarning = data.status === 'VERIFIED' && vettedChanged;

  const save = async () => {
    setError(''); setOk('');
    if (reviewWarning && !window.confirm('You changed your qualification, certifications, licences or specialisations. Your profile will go back for review and you will not get new job offers until it is approved again. Save anyway?')) return;
    setBusy(true);
    try {
      const payload = {
        residentialLocation: form.residentialLocation, emergencyContactName: form.emergencyContactName, emergencyContactPhone: form.emergencyContactPhone,
        highestQualification: form.highestQualification, institution: form.institution, yearsExperience: form.yearsExperience, previousEmployment: form.previousEmployment,
        references: form.references, specialisations: form.specialisations,
        certifications: form.certifications.map((c) => ({ title: c.title, institution: c.institution, year: c.year.trim() ? c.year.trim() : undefined })),
        licences: form.licences,
        county: form.county, subCounty: form.subCounty, maxTravelKm: form.maxTravelKm, availabilityNote: form.availabilityNote,
        preferredLocations: form.preferredLocations.split(',').map((s) => s.trim()).filter(Boolean),
      };
      const r = await api.put<{ saved: boolean; sentForReview: boolean }>('/engineers/me/profile', payload);
      setOk(r.sentForReview ? 'Saved. Your profile is back under review, and we will email you when it is approved.' : 'Profile saved.');
      setOpen(false);
      await load();
      onSaved?.();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const cancel = () => { setForm(toForm(data)); setOpen(false); setError(''); };

  return (
    <section className="rounded-xl2 border border-line p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Your profile</h2>
          <p className="mt-1 text-sm">{data.fullName} • {data.email} • ID ending {data.nationalIdLast4} • {data.county}, {data.subCounty}</p>
        </div>
        {!open && editable && <button className="btn-outline !py-2" onClick={() => { setOk(''); setOpen(true); }}>Edit profile</button>}
      </div>
      {ok && <div className="mt-4"><Alert kind="success">{ok}</Alert></div>}
      {!editable && <div className="mt-4"><Alert>Your account is not active. Contact A-IOT support to update your profile.</Alert></div>}

      {open && (
        <div className="mt-6 space-y-8">
          {error && <Alert>{error}</Alert>}
          <p className="text-sm">Your name and ID number must match the documents we verified, so contact A-IOT support to change them. Use <strong>Change number</strong> above for your phone number.</p>

          <div className="space-y-4">
            <h3 className="font-bold text-navy-900">Where you work</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label" htmlFor="pf-res">Where you live</label><input id="pf-res" className="input" {...text('residentialLocation')} /></div>
              <div><label className="label" htmlFor="pf-county">County</label>
                <select id="pf-county" className="input" value={form.county} onChange={(e) => set('county', e.target.value)}>{COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div><label className="label" htmlFor="pf-sub">Sub-county or area</label><input id="pf-sub" className="input" {...text('subCounty')} /></div>
              <div><label className="label" htmlFor="pf-km">Furthest you will travel (km)</label><input id="pf-km" type="number" min={1} max={500} className="input" {...text('maxTravelKm')} /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="pf-pref">Other areas you cover (separate with commas)</label><input id="pf-pref" className="input" placeholder="Westlands, Kasarani, Thika" {...text('preferredLocations')} /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="pf-avail">Availability note</label><textarea id="pf-avail" rows={2} className="input" value={form.availabilityNote} onChange={(e) => set('availabilityNote', e.target.value)} /></div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="font-bold text-navy-900">Experience and qualifications</h3>
            {data.status === 'VERIFIED' && <Alert kind="info">Changing your qualification, institution, certifications, licences or specialisations sends your profile back for review. Everything else saves straight away.</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label" htmlFor="pf-qual">Highest qualification</label><input id="pf-qual" className="input" {...text('highestQualification')} /></div>
              <div><label className="label" htmlFor="pf-inst">Institution</label><input id="pf-inst" className="input" {...text('institution')} /></div>
              <div><label className="label" htmlFor="pf-years">Years of experience</label><input id="pf-years" type="number" min={0} max={60} className="input" {...text('yearsExperience')} /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="pf-prev">Previous employment</label><textarea id="pf-prev" rows={2} className="input" value={form.previousEmployment} onChange={(e) => set('previousEmployment', e.target.value)} /></div>
            </div>

            <fieldset>
              <legend className="label">Specialisations</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {SPECIALISATIONS.map((s) => (
                  <label key={s.slug} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.specialisations.includes(s.slug)} onChange={(e) => set('specialisations', e.target.checked ? [...form.specialisations, s.slug] : form.specialisations.filter((x) => x !== s.slug))} />
                    {s.name}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <div className="flex items-center justify-between"><span className="label !mb-0">Certifications</span>
                <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-electric" disabled={form.certifications.length >= 20} onClick={() => set('certifications', [...form.certifications, { title: '', institution: '', year: '' }])}><Plus size={15} /> Add</button></div>
              {form.certifications.length === 0 && <p className="mt-1 text-sm">None added.</p>}
              <div className="mt-2 space-y-2">
                {form.certifications.map((c, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[2fr_2fr_6rem_auto]">
                    <input aria-label="Certification title" placeholder="Title" className="input" value={c.title} onChange={(e) => set('certifications', form.certifications.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    <input aria-label="Issued by" placeholder="Issued by" className="input" value={c.institution} onChange={(e) => set('certifications', form.certifications.map((x, j) => (j === i ? { ...x, institution: e.target.value } : x)))} />
                    <input aria-label="Year" placeholder="Year" inputMode="numeric" className="input" value={c.year} onChange={(e) => set('certifications', form.certifications.map((x, j) => (j === i ? { ...x, year: e.target.value.replace(/\D/g, '').slice(0, 4) } : x)))} />
                    <button type="button" aria-label="Remove certification" className="text-red-700" onClick={() => set('certifications', form.certifications.filter((_, j) => j !== i))}><Trash2 size={18} /></button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between"><span className="label !mb-0">Professional licences</span>
                <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-electric" disabled={form.licences.length >= 10} onClick={() => set('licences', [...form.licences, { body: '', licenceNumber: '' }])}><Plus size={15} /> Add</button></div>
              {form.licences.length === 0 && <p className="mt-1 text-sm">None added.</p>}
              <div className="mt-2 space-y-2">
                {form.licences.map((l, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[2fr_2fr_auto]">
                    <input aria-label="Licensing body" placeholder="Licensing body" className="input" value={l.body} onChange={(e) => set('licences', form.licences.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
                    <input aria-label="Licence number" placeholder="Licence number" className="input" value={l.licenceNumber} onChange={(e) => set('licences', form.licences.map((x, j) => (j === i ? { ...x, licenceNumber: e.target.value } : x)))} />
                    <button type="button" aria-label="Remove licence" className="text-red-700" onClick={() => set('licences', form.licences.filter((_, j) => j !== i))}><Trash2 size={18} /></button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="font-bold text-navy-900">Contacts</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label" htmlFor="pf-ecn">Emergency contact name</label><input id="pf-ecn" className="input" {...text('emergencyContactName')} /></div>
              <div><label className="label" htmlFor="pf-ecp">Emergency contact phone</label><input id="pf-ecp" inputMode="tel" className="input" {...text('emergencyContactPhone')} /></div>
            </div>
            <div>
              <div className="flex items-center justify-between"><span className="label !mb-0">References</span>
                <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-electric" disabled={form.references.length >= 5} onClick={() => set('references', [...form.references, { name: '', phone: '', relationship: '' }])}><Plus size={15} /> Add</button></div>
              {form.references.length === 0 && <p className="mt-1 text-sm">None added.</p>}
              <div className="mt-2 space-y-2">
                {form.references.map((r, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[2fr_2fr_2fr_auto]">
                    <input aria-label="Reference name" placeholder="Name" className="input" value={r.name} onChange={(e) => set('references', form.references.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <input aria-label="Reference phone" placeholder="Phone" inputMode="tel" className="input" value={r.phone} onChange={(e) => set('references', form.references.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))} />
                    <input aria-label="Relationship" placeholder="Relationship" className="input" value={r.relationship} onChange={(e) => set('references', form.references.map((x, j) => (j === i ? { ...x, relationship: e.target.value } : x)))} />
                    <button type="button" aria-label="Remove reference" className="text-red-700" onClick={() => set('references', form.references.filter((_, j) => j !== i))}><Trash2 size={18} /></button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex gap-3 border-t border-line pt-5">
            <button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving...' : 'Save changes'}</button>
            <button className="btn-outline" disabled={busy} onClick={cancel}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
