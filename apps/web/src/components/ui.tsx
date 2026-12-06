import { ReactNode } from 'react';
import { FieldError } from 'react-hook-form';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: FieldError | { message?: string }; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && !error && <p className="mt-1.5 text-sm text-slate-500">{hint}</p>}
      {error?.message && <p className="field-error" role="alert">{error.message}</p>}
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = { error: 'border-red-200 bg-red-50 text-red-800', success: 'border-emerald-200 bg-emerald-50 text-emerald-800', info: 'border-electric/20 bg-electric-100 text-navy-900' }[kind];
  const Icon = kind === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${styles}`}>
      <Icon size={18} className="mt-0.5 shrink-0" /><div>{children}</div>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="bg-navy-900 text-white">
      <div className="container-x py-14 sm:py-20">
        <h1 className="max-w-3xl text-4xl font-extrabold text-white sm:text-5xl">{title}</h1>
        {children && <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-300">{children}</p>}
      </div>
    </section>
  );
}

export function FormShell({ title, subtitle, children, wide = false }: { title: string; subtitle?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="bg-mist py-10 sm:py-14">
      <div className={`container-x ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="rounded-xl2 border border-line bg-white p-6 shadow-sm sm:p-9">
          <h1 className="text-3xl font-extrabold">{title}</h1>
          {subtitle && <p className="mt-2 text-slate-body">{subtitle}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Applies server-side field errors (from the API's 400 response) onto a react-hook-form instance. */
export function applyServerErrors(err: unknown, setError: (name: any, e: { message: string }) => void): string {
  const e = err as { message?: string; errors?: { field: string; message: string }[] };
  e.errors?.forEach((x) => x.field && setError(x.field, { message: x.message }));
  return e.message ?? 'Something went wrong. Please try again.';
}

export const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' }).format(new Date(iso));
