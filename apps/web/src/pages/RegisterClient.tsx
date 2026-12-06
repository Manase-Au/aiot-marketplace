import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { registerClientSchema } from '@aiot/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, Field, FormShell, applyServerErrors } from '../components/ui';

export default function RegisterClient() {
  const { startSession } = useAuth();
  const nav = useNavigate();
  const [error, setError] = useState('');
  const { register, handleSubmit, watch, setError: setFieldError, formState: { errors, isSubmitting } } =
    useForm<any>({ resolver: zodResolver(registerClientSchema), defaultValues: { accountType: 'INDIVIDUAL' } });
  const isBusiness = watch('accountType') === 'BUSINESS';

  const onSubmit = handleSubmit(async (values) => {
    setError('');
    try {
      const { accessToken } = await api.post<{ accessToken: string }>('/auth/register/client', values, { token: null });
      await startSession(accessToken);
      nav('/dashboard', { replace: true });
    } catch (e) { setError(applyServerErrors(e, setFieldError)); }
  });

  return (
    <FormShell title="Create your account" subtitle="Describe a problem, get a quotation and a verified engineer.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <fieldset>
          <legend className="label">Account type</legend>
          <div className="grid grid-cols-2 gap-3">
            {[['INDIVIDUAL', 'Individual'], ['BUSINESS', 'Business']].map(([v, l]) => (
              <label key={v} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-4 py-3 font-semibold text-navy-900 has-[:checked]:border-electric has-[:checked]:bg-electric-100">
                <input type="radio" value={v} className="accent-electric" {...register('accountType')} />{l}
              </label>
            ))}
          </div>
        </fieldset>
        {isBusiness && <Field label="Company name" error={errors.companyName as any} htmlFor="companyName"><input id="companyName" className="input" autoComplete="organization" {...register('companyName')} /></Field>}
        <Field label="Full name" error={errors.fullName as any} htmlFor="fullName"><input id="fullName" className="input" autoComplete="name" {...register('fullName')} /></Field>
        <Field label="Email" error={errors.email as any} htmlFor="email"><input id="email" type="email" className="input" autoComplete="email" {...register('email')} /></Field>
        <Field label="Phone number" error={errors.phone as any} htmlFor="phone" hint="Kenyan number, e.g. 0712 345 678"><input id="phone" type="tel" className="input" autoComplete="tel" {...register('phone')} /></Field>
        <Field label="Password" error={errors.password as any} htmlFor="password" hint="At least 10 characters with upper case, lower case and a number."><input id="password" type="password" className="input" autoComplete="new-password" {...register('password')} /></Field>
        <div>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 accent-electric" {...register('acceptTerms')} />
            <span>I accept the terms of service and understand how A-IOT uses my personal data as described in the privacy notice.</span></label>
          {errors.acceptTerms && <p className="field-error" role="alert">{(errors.acceptTerms as any).message}</p>}
        </div>
        <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? 'Creating account...' : 'Create account'}</button>
        <p className="text-center text-sm">Already registered? <Link to="/login" className="font-semibold text-electric hover:underline">Sign in</Link></p>
      </form>
    </FormShell>
  );
}
