import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, resetPasswordSchema } from '@aiot/shared';
import { api } from '../lib/api';
import { Alert, Field, FormShell, applyServerErrors } from '../components/ui';
import { useAuth } from '../lib/auth';

export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const { user, reload } = useAuth();
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const [message, setMessage] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; ran.current = true; // tokens are single-use; avoid the StrictMode double call
    if (!token) { setState('failed'); setMessage('This link is missing its token.'); return; }
    api.post('/auth/verify-email', { token }, { token: null })
      .then(async () => { setState('done'); if (user) await reload(); })
      .catch((e) => { setState('failed'); setMessage(e.message); });
  }, [token, user, reload]);

  return (
    <FormShell title="Email verification">
      {state === 'working' && <p>Verifying your email...</p>}
      {state === 'done' && <><Alert kind="success">Your email address is verified.</Alert><Link to="/dashboard" className="btn-primary mt-6">Go to dashboard</Link></>}
      {state === 'failed' && <><Alert>{message}</Alert><p className="mt-4 text-sm">Sign in and use "Resend verification email" on your dashboard to get a new link.</p><Link to="/login" className="btn-primary mt-5">Sign in</Link></>}
    </FormShell>
  );
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(forgotPasswordSchema) });
  const onSubmit = handleSubmit(async (v) => {
    try { await api.post('/auth/forgot-password', v, { token: null }); setSent(true); } catch (e) { setError((e as Error).message); }
  });
  return (
    <FormShell title="Reset your password" subtitle="Enter your email and we will send you a link to choose a new password.">
      {sent ? <Alert kind="success">If an account exists for that email, a reset link is on its way. It expires in one hour.</Alert> : (
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          {error && <Alert>{error}</Alert>}
          <Field label="Email" error={errors.email as any} htmlFor="email"><input id="email" type="email" className="input" autoComplete="email" {...register('email')} /></Field>
          <button className="btn-primary w-full" disabled={isSubmitting}>Send reset link</button>
          <p className="text-center text-sm"><Link to="/login" className="font-semibold text-electric hover:underline">Back to sign in</Link></p>
        </form>
      )}
    </FormShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [error, setError] = useState('');
  const { register, handleSubmit, setError: setFieldError, formState: { errors, isSubmitting } } =
    useForm<any>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { token: params.get('token') ?? '' } });
  const onSubmit = handleSubmit(async (v) => {
    try { await api.post('/auth/reset-password', v, { token: null }); nav('/login', { replace: true }); }
    catch (e) { setError(applyServerErrors(e, setFieldError)); }
  });
  return (
    <FormShell title="Choose a new password">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <input type="hidden" {...register('token')} />
        <Field label="New password" error={errors.password as any} htmlFor="pw" hint="At least 10 characters with upper case, lower case and a number."><input id="pw" type="password" className="input" autoComplete="new-password" {...register('password')} /></Field>
        <button className="btn-primary w-full" disabled={isSubmitting}>Save new password</button>
      </form>
    </FormShell>
  );
}
