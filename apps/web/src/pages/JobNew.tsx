import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { COUNTIES, SEVERITIES, createJobSchema } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, Field, FormShell, applyServerErrors } from '../components/ui';

interface Category { id: string; slug: string; name: string; description: string; subcategories: { id: string; name: string }[] }
const STEPS = ['Service', 'Issue', 'Location', 'Files', 'Review'] as const;
const STEP_FIELDS: string[][] = [
  ['subcategoryId'],
  ['title', 'description', 'equipmentType', 'equipmentBrand', 'equipmentModel', 'severity', 'preferredDate', 'preferredTime', 'isUrgent'],
  ['county', 'subCounty', 'estate', 'buildingName', 'physicalAddress', 'latitude', 'longitude', 'contactName', 'contactPhone'],
  [], [],
];
const MAX_FILES = 12; const MAX_MB = 10; const MAX_VIDEO_MB = 50;
const okType = (f: File) => /^(image\/(jpeg|png|webp)|application\/pdf|video\/mp4)$/.test(f.type);

export default function JobNew() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [cats, setCats] = useState<Category[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const [geoMsg, setGeoMsg] = useState('');
  const { register, handleSubmit, trigger, setValue, getValues, setError: setFieldError, watch, formState: { errors, isSubmitting } } =
    useForm<any>({ resolver: zodResolver(createJobSchema), defaultValues: { severity: 'MEDIUM', isUrgent: false } });

  useEffect(() => { api.get<Category[]>('/catalogue/categories', { token: null }).then(setCats).catch((e) => setError(e.message)); }, []);
  const err = (n: string) => (errors as any)[n];
  const selectedSub = watch('subcategoryId');

  const next = async () => { if (await trigger(STEP_FIELDS[step] as any)) { setStep((s) => s + 1); window.scrollTo({ top: 0 }); } };

  const addFiles = (list: FileList | null) => {
    setFileError('');
    const incoming = Array.from(list ?? []);
    const bad = incoming.find((f) => !okType(f) || f.size > (f.type.startsWith('video') ? MAX_VIDEO_MB : MAX_MB) * 1024 * 1024);
    if (bad) return setFileError(`"${bad.name}" is not allowed. Use JPG, PNG, WebP or PDF up to ${MAX_MB} MB, or MP4 video up to ${MAX_VIDEO_MB} MB.`);
    if (files.length + incoming.length > MAX_FILES) return setFileError(`You can attach up to ${MAX_FILES} files.`);
    setFiles([...files, ...incoming]);
  };

  const locate = () => {
    setGeoMsg('');
    if (!navigator.geolocation) return setGeoMsg('Your browser cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (p) => { setValue('latitude', Number(p.coords.latitude.toFixed(6))); setValue('longitude', Number(p.coords.longitude.toFixed(6))); setGeoMsg('Location added to your request.'); },
      () => setGeoMsg('We could not get your location. You can skip this step.'), { enableHighAccuracy: true, timeout: 10000 });
  };

  const onSubmit = handleSubmit(async (values) => {
    setError('');
    try {
      const job = await api.post<{ id: string; reference: string }>('/jobs', values);
      let failed = 0;
      for (const f of files) {
        try { const form = new FormData(); form.append('file', f); await api.upload(`/jobs/${job.id}/attachments`, form); } catch { failed++; }
      }
      nav(`/jobs/${job.id}`, { replace: true, state: { submitted: job.reference, failedUploads: failed } });
    } catch (e) { setError(applyServerErrors(e, setFieldError)); }
  }, () => setError('Some answers need attention. Go back through the steps to fix them.'));

  const v = getValues();
  const subName = cats.flatMap((c) => c.subcategories.map((s) => ({ ...s, cat: c.name }))).find((s) => s.id === selectedSub);

  return (
    <FormShell wide title="New service request" subtitle={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}>
      <ol className="mb-7 flex gap-2" aria-label="Progress">{STEPS.map((s, i) => <li key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-electric' : 'bg-line'}`} aria-current={i === step ? 'step' : undefined}><span className="sr-only">{s}</span></li>)}</ol>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}

        <div className={step === 0 ? 'space-y-6' : 'hidden'}>
          {cats.map((c) => (
            <fieldset key={c.id}>
              <legend className="font-display text-lg font-bold text-navy-900">{c.name}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {c.subcategories.map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3.5 py-2.5 text-sm has-[:checked]:border-electric has-[:checked]:bg-electric-100">
                    <input type="radio" value={s.id} className="accent-electric" {...register('subcategoryId')} />{s.name}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          {err('subcategoryId') && <p className="field-error" role="alert">{err('subcategoryId').message}</p>}
        </div>

        <div className={step === 1 ? 'space-y-5' : 'hidden'}>
          <Field label="Job title" error={err('title')} htmlFor="title"><input id="title" className="input" placeholder="e.g. Three CCTV cameras offline" {...register('title')} /></Field>
          <Field label="What is the problem?" error={err('description')} htmlFor="desc" hint="What happened, when it started and anything you have tried."><textarea id="desc" rows={5} className="input" {...register('description')} /></Field>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Equipment type" error={err('equipmentType')} htmlFor="eqt"><input id="eqt" className="input" placeholder="e.g. CCTV system" {...register('equipmentType')} /></Field>
            <Field label="Brand (optional)" error={err('equipmentBrand')} htmlFor="eqb"><input id="eqb" className="input" {...register('equipmentBrand')} /></Field>
            <Field label="Model (optional)" error={err('equipmentModel')} htmlFor="eqm"><input id="eqm" className="input" {...register('equipmentModel')} /></Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="How serious is it?" error={err('severity')} htmlFor="sev"><select id="sev" className="input" {...register('severity')}>{SEVERITIES.map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}</select></Field>
            <Field label="Preferred date (optional)" error={err('preferredDate')} htmlFor="pd"><input id="pd" type="date" className="input" {...register('preferredDate')} /></Field>
            <Field label="Preferred time (optional)" error={err('preferredTime')} htmlFor="pt"><input id="pt" type="time" className="input" {...register('preferredTime')} /></Field>
          </div>
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="accent-electric" {...register('isUrgent')} /> This is urgent and needs attention as soon as possible</label>
        </div>

        <div className={step === 2 ? 'space-y-5' : 'hidden'}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="County" error={err('county')} htmlFor="county"><select id="county" className="input" defaultValue="" {...register('county')}><option value="" disabled>Select county</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Sub-county" error={err('subCounty')} htmlFor="sub"><input id="sub" className="input" {...register('subCounty')} /></Field>
            <Field label="Estate or neighbourhood" error={err('estate')} htmlFor="estate"><input id="estate" className="input" {...register('estate')} /></Field>
            <Field label="Building name (optional)" error={err('buildingName')} htmlFor="bld"><input id="bld" className="input" {...register('buildingName')} /></Field>
          </div>
          <Field label="Physical address" error={err('physicalAddress')} htmlFor="addr" hint="Only the engineer assigned to your job will see this."><input id="addr" className="input" autoComplete="street-address" {...register('physicalAddress')} /></Field>
          <div className="rounded-lg bg-mist p-4">
            <p className="text-sm font-semibold text-navy-900">Pin your location (optional)</p>
            <p className="mt-1 text-sm">Share this device's location so the engineer can find you faster. Map selection arrives in a later release.</p>
            <button type="button" className="btn-outline mt-3 !py-2" onClick={locate}>Use my current location</button>
            {geoMsg && <p className="mt-2 text-sm" role="status">{geoMsg}</p>}
            <input type="hidden" {...register('latitude')} /><input type="hidden" {...register('longitude')} />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Contact person on site" error={err('contactName')} htmlFor="cn"><input id="cn" className="input" {...register('contactName')} /></Field>
            <Field label="Contact phone" error={err('contactPhone')} htmlFor="cp"><input id="cp" type="tel" className="input" placeholder="0712 345 678" {...register('contactPhone')} /></Field>
          </div>
        </div>

        <div className={step === 3 ? 'space-y-4' : 'hidden'}>
          <p>Photos, a short video or documents help us quote accurately. This step is optional.</p>
          {fileError && <Alert>{fileError}</Alert>}
          <label className="btn-outline cursor-pointer">Choose files
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4" className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} /></label>
          {files.length > 0 && (
            <ul className="divide-y divide-line border-y border-line text-sm">
              {files.map((f, i) => <li key={`${f.name}${i}`} className="flex items-center justify-between py-2"><span className="truncate">{f.name} <span className="text-slate-500">({(f.size / 1048576).toFixed(1)} MB)</span></span><button type="button" className="font-semibold text-red-700" onClick={() => setFiles(files.filter((_, n) => n !== i))}>Remove</button></li>)}
            </ul>
          )}
        </div>

        <div className={step === 4 ? 'space-y-4' : 'hidden'}>
          {step === 4 && (
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt>Service</dt><dd className="font-semibold text-navy-900">{subName ? `${subName.cat}: ${subName.name}` : ''}</dd>
              <dt>Title</dt><dd>{v.title}</dd><dt>Problem</dt><dd className="whitespace-pre-wrap">{v.description}</dd>
              <dt>Equipment</dt><dd>{[v.equipmentType, v.equipmentBrand, v.equipmentModel].filter(Boolean).join(' / ')}</dd>
              <dt>Severity</dt><dd>{v.severity?.toLowerCase()}{v.isUrgent ? ', urgent' : ''}</dd>
              <dt>Preferred time</dt><dd>{[v.preferredDate, v.preferredTime].filter(Boolean).join(' at ') || 'No preference'}</dd>
              <dt>Location</dt><dd>{[v.buildingName, v.estate, v.subCounty, v.county].filter(Boolean).join(', ')}<br />{v.physicalAddress}{v.latitude ? ' (pin added)' : ''}</dd>
              <dt>Contact</dt><dd>{v.contactName}, {v.contactPhone}</dd>
              <dt>Files</dt><dd>{files.length ? `${files.length} attached` : 'None'}</dd>
            </dl>
          )}
          <Alert kind="info">A unique job reference is created when you submit. You will receive a quotation to accept before any payment is due.</Alert>
        </div>

        <div className="flex items-center justify-between pt-2">
          {step > 0 ? <button type="button" className="btn-outline" onClick={() => setStep(step - 1)}>Back</button> : <span />}
          {step < STEPS.length - 1 ? <button type="button" className="btn-primary" onClick={next}>Continue</button>
            : <button className="btn-primary" disabled={isSubmitting}>{isSubmitting ? 'Submitting...' : 'Submit request'}</button>}
        </div>
      </form>
    </FormShell>
  );
}
