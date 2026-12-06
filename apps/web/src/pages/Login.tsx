import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema } from '@aiot/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, Field, FormShell } from '../components/ui';

type Step = 'credentials' | 'mfa' | 'setup';
interface LoginResult { status: 'ok' | 'mfa_required' | 'mfa_setup_required'; accessToken?: string; setupToken?: string }

export default function Login() {
  const { startSession } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState<Step>('credentials');
  const [error, setError] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [qr, setQr] = useState<{ qrDataUrl: string; secret: string } | null>(null);
  const { register, handleSubmit, getValues, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(loginSchema) });
  const [code, setCode] = useState('');

  const finish = async (token: string) => {
    const me = await startSession(token);
    nav(me.role === 'ADMIN' || me.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard', { replace: true });
  };

  const onSubmit = handleSubmit(async (values) => {
    setError('');
    try {
      const r = await api.post<LoginResult>('/auth/login', values, { token: null });
      if (r.status === 'ok') return await finish(r.accessToken!);
      if (r.status === 'mfa_required') return setStep('mfa');
      setSetupToken(r.setupToken!);
      setQr(await api.post('/auth/mfa/setup', undefined, { token: r.setupToken }));
      setStep('setup');
    } catch (e) { setError((e as Error).message); }
  });

  const submitCode = async () => {
    setError('');
    try {
      if (step === 'mfa') {
        const r = await api.post<LoginResult>('/auth/login', { ...getValues(), mfaCode: code }, { token: null });
        await finish(r.accessToken!);
      } else {
        const r = await api.post<{ accessToken: string }>('/auth/mfa/confirm', { code }, { token: setupToken });
        await finish(r.accessToken);
      }
    } catch (e) { setError((e as Error).message); }
  };

  if (step !== 'credentials') {
    return (
      <FormShell title={step === 'setup' ? 'Set up two-factor authentication' : 'Enter your authentication code'}
        subtitle={step === 'setup' ? 'Administrator accounts require an authenticator app (Google Authenticator, Microsoft Authenticator, Authy).' : 'Open your authenticator app and enter the 6-digit code.'}>
        <div className="space-y-5">
          {error && <Alert>{error}</Alert>}
          {step === 'setup' && qr && (
            <div className="space-y-3">
              <img src={qr.qrDataUrl} alt="QR code for your authenticator app" className="mx-auto h-44 w-44" />
              <p className="text-center text-sm">Can't scan? Enter this key manually: <code className="rounded bg-mist px-1.5 py-0.5 font-mono text-navy-900">{qr.secret}</code></p>
            </div>
          )}
          <Field label="6-digit code" htmlFor="mfa"><input id="mfa" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="input tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
          <button className="btn-primary w-full" disabled={code.length !== 6} onClick={submitCode}>{step === 'setup' ? 'Turn on and sign in' : 'Verify and sign in'}</button>
        </div>
      </FormShell>
    );
  }

  return (
    <FormShell title="Sign in" subtitle="Welcome back to A-IOT.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Email" error={errors.email as any} htmlFor="email"><input id="email" type="email" autoComplete="email" className="input" {...register('email')} /></Field>
        <Field label="Password" error={errors.password as any} htmlFor="password"><input id="password" type="password" autoComplete="current-password" className="input" {...register('password')} /></Field>
        <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in...' : 'Sign in'}</button>
        <div className="flex justify-between text-sm">
          <Link to="/forgot-password" className="font-semibold text-electric hover:underline">Forgot password?</Link>
          <Link to="/register" className="font-semibold text-electric hover:underline">Create an account</Link>
        </div>
      </form>
    </FormShell>
  );
}
