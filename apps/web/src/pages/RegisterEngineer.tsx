import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { COUNTIES, SPECIALISATIONS, registerEngineerSchema } from '@aiot/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, Field, FormShell, applyServerErrors } from '../components/ui';

const STEPS = ['Account', 'Professional', 'Coverage', 'Review'] as const;
const STEP_FIELDS: string[][] = [
  ['fullName', 'email', 'phone', 'password', 'nationalIdNumber', 'residentialLocation', 'emergencyContactName', 'emergencyContactPhone'],
  ['highestQualification', 'institution', 'yearsExperience', 'previousEmployment', 'certifications', 'licences', 'references'],
  ['specialisations', 'county', 'subCounty', 'maxTravelKm', 'availabilityNote'],
  ['acceptTerms'],
];

export default function RegisterEngineer() {
  const { startSession } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [preferred, setPreferred] = useState('');
  const { register, control, handleSubmit, trigger, setError: setFieldError, getValues, formState: { errors, isSubmitting } } =
    useForm<any>({ resolver: zodResolver(registerEngineerSchema), defaultValues: { certifications: [], licences: [], references: [], specialisations: [], maxTravelKm: 20 } });
  const certs = useFieldArray({ control, name: 'certifications' });
  const lics = useFieldArray({ control, name: 'licences' });
  const refs = useFieldArray({ control, name: 'references' });

  const next = async () => { if (await trigger(STEP_FIELDS[step] as any)) { setStep((s) => s + 1); window.scrollTo({ top: 0 }); } };

  const onSubmit = handleSubmit(async (values) => {
    setError('');
    try {
      const body = { ...values, preferredLocations: preferred.split(',').map((s) => s.trim()).filter(Boolean) };
      const { accessToken } = await api.post<{ accessToken: string }>('/auth/register/engineer', body, { token: null });
      await startSession(accessToken);
      nav('/dashboard', { replace: true });
    } catch (e) { setError(applyServerErrors(e, setFieldError)); }
  }, () => setError('Some answers need attention. Go back through the steps to fix them.'));

  const err = (n: string) => (errors as any)[n];
  return (
    <FormShell wide title="Apply as an engineer" subtitle={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}. You will upload your documents right after you register.`}>
      <ol className="mb-7 flex gap-2" aria-label="Progress">
        {STEPS.map((s, i) => <li key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-electric' : 'bg-line'}`} aria-current={i === step ? 'step' : undefined}><span className="sr-only">{s}</span></li>)}
      </ol>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}

        <div className={step === 0 ? 'grid gap-5 sm:grid-cols-2' : 'hidden'}>
          <Field label="Full legal name" error={err('fullName')} htmlFor="fullName"><input id="fullName" className="input" autoComplete="name" {...register('fullName')} /></Field>
          <Field label="National ID or passport number" error={err('nationalIdNumber')} htmlFor="nid"><input id="nid" className="input" autoComplete="off" {...register('nationalIdNumber')} /></Field>
          <Field label="Email" error={err('email')} htmlFor="email"><input id="email" type="email" className="input" autoComplete="email" {...register('email')} /></Field>
          <Field label="Phone number" error={err('phone')} htmlFor="phone"><input id="phone" type="tel" className="input" autoComplete="tel" {...register('phone')} /></Field>
          <Field label="Password" error={err('password')} htmlFor="password" hint="At least 10 characters with upper case, lower case and a number."><input id="password" type="password" className="input" autoComplete="new-password" {...register('password')} /></Field>
          <Field label="Residential location" error={err('residentialLocation')} htmlFor="res"><input id="res" className="input" placeholder="Estate and town" {...register('residentialLocation')} /></Field>
          <Field label="Emergency contact name (optional)" error={err('emergencyContactName')} htmlFor="ecn"><input id="ecn" className="input" {...register('emergencyContactName')} /></Field>
          <Field label="Emergency contact phone (optional)" error={err('emergencyContactPhone')} htmlFor="ecp"><input id="ecp" type="tel" className="input" {...register('emergencyContactPhone')} /></Field>
        </div>

        <div className={step === 1 ? 'space-y-6' : 'hidden'}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Highest academic qualification" error={err('highestQualification')} htmlFor="hq"><input id="hq" className="input" placeholder="e.g. Diploma in ICT" {...register('highestQualification')} /></Field>
            <Field label="Institution attended" error={err('institution')} htmlFor="inst"><input id="inst" className="input" {...register('institution')} /></Field>
            <Field label="Years of experience" error={err('yearsExperience')} htmlFor="yrs"><input id="yrs" type="number" min={0} className="input" {...register('yearsExperience')} /></Field>
            <Field label="Previous employment (optional)" error={err('previousEmployment')} htmlFor="prev"><input id="prev" className="input" {...register('previousEmployment')} /></Field>
          </div>

          <fieldset className="space-y-3"><legend className="label">Professional certifications</legend>
            {certs.fields.map((f, i) => (
              <div key={f.id} className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr_auto]">
                <input aria-label="Certificate title" placeholder="Title" className="input" {...register(`certifications.${i}.title`)} />
                <input aria-label="Issuing institution" placeholder="Issued by" className="input" {...register(`certifications.${i}.institution`)} />
                <input aria-label="Year" placeholder="Year" type="number" className="input" {...register(`certifications.${i}.year`)} />
                <button type="button" className="text-sm font-semibold text-red-700" onClick={() => certs.remove(i)}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn-outline !py-2" onClick={() => certs.append({ title: '' })}>Add certification</button>
          </fieldset>

          <fieldset className="space-y-3"><legend className="label">Professional licences (if your trade requires them)</legend>
            {lics.fields.map((f, i) => (
              <div key={f.id} className="grid gap-3 sm:grid-cols-[2fr_2fr_auto]">
                <input aria-label="Licensing body" placeholder="Licensing body" className="input" {...register(`licences.${i}.body`)} />
                <input aria-label="Licence number" placeholder="Licence number" className="input" {...register(`licences.${i}.licenceNumber`)} />
                <button type="button" className="text-sm font-semibold text-red-700" onClick={() => lics.remove(i)}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn-outline !py-2" onClick={() => lics.append({ body: '', licenceNumber: '' })}>Add licence</button>
          </fieldset>

          <fieldset className="space-y-3"><legend className="label">Professional references</legend>
            {refs.fields.map((f, i) => (
              <div key={f.id} className="grid gap-3 sm:grid-cols-[2fr_2fr_2fr_auto]">
                <input aria-label="Reference name" placeholder="Name" className="input" {...register(`references.${i}.name`)} />
                <input aria-label="Reference phone" placeholder="Phone" type="tel" className="input" {...register(`references.${i}.phone`)} />
                <input aria-label="Relationship" placeholder="Relationship" className="input" {...register(`references.${i}.relationship`)} />
                <button type="button" className="text-sm font-semibold text-red-700" onClick={() => refs.remove(i)}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn-outline !py-2" onClick={() => refs.append({ name: '', phone: '' })}>Add reference</button>
          </fieldset>
        </div>

        <div className={step === 2 ? 'space-y-6' : 'hidden'}>
          <fieldset>
            <legend className="label">Technical specialisations (choose all that apply)</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SPECIALISATIONS.map((s) => (
                <label key={s.slug} className="flex items-start gap-2.5 rounded-lg border border-line px-3.5 py-2.5 text-sm has-[:checked]:border-electric has-[:checked]:bg-electric-100">
                  <input type="checkbox" value={s.slug} className="mt-0.5 accent-electric" {...register('specialisations')} /><span>{s.name}</span>
                </label>
              ))}
            </div>
            {err('specialisations') && <p className="field-error" role="alert">{err('specialisations').message}</p>}
          </fieldset>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="County" error={err('county')} htmlFor="county">
              <select id="county" className="input" defaultValue="" {...register('county')}><option value="" disabled>Select county</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select>
            </Field>
            <Field label="Sub-county" error={err('subCounty')} htmlFor="sub"><input id="sub" className="input" {...register('subCounty')} /></Field>
            <Field label="Preferred working locations" htmlFor="pref" hint="Separate with commas, e.g. Kilimani, Westlands, Karen"><input id="pref" className="input" value={preferred} onChange={(e) => setPreferred(e.target.value)} /></Field>
            <Field label="Maximum travel distance (km)" error={err('maxTravelKm')} htmlFor="km"><input id="km" type="number" min={1} className="input" {...register('maxTravelKm')} /></Field>
          </div>
          <Field label="Availability (optional)" error={err('availabilityNote')} htmlFor="avail"><textarea id="avail" rows={3} className="input" placeholder="Days and hours you can take jobs" {...register('availabilityNote')} /></Field>
        </div>

        <div className={step === 3 ? 'space-y-5' : 'hidden'}>
          <Alert kind="info">After you submit, your account is <strong>pending verification</strong>. Upload your ID, certificates and licences from your dashboard. You cannot receive jobs until an administrator approves you.</Alert>
          {step === 3 && <p className="text-sm">Applying as <strong className="text-navy-900">{getValues('fullName')}</strong> ({getValues('email')}) in {getValues('county')}.</p>}
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 accent-electric" {...register('acceptTerms')} /><span>I confirm the information is accurate. I accept the engineer terms and understand how A-IOT uses and protects my personal data and identification documents.</span></label>
          {err('acceptTerms') && <p className="field-error" role="alert">{err('acceptTerms').message}</p>}
        </div>

        <div className="flex items-center justify-between pt-2">
          {step > 0 ? <button type="button" className="btn-outline" onClick={() => setStep(step - 1)}>Back</button> : <Link to="/become-an-engineer" className="text-sm font-semibold text-electric hover:underline">How it works</Link>}
          {step < STEPS.length - 1
            ? <button type="button" className="btn-primary" onClick={next}>Continue</button>
            : <button className="btn-primary" disabled={isSubmitting}>{isSubmitting ? 'Submitting...' : 'Submit application'}</button>}
        </div>
      </form>
    </FormShell>
  );
}
