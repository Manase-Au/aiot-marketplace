import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { contactSchema } from '@aiot/shared';
import { api } from '../lib/api';
import { site } from '../lib/site';
import { Alert, Field, PageHeader, applyServerErrors } from '../components/ui';

export default function Contact() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(contactSchema), defaultValues: { topic: 'SUPPORT' } });

  const onSubmit = handleSubmit(async (values) => {
    setError('');
    try { await api.post('/contact', values); setDone(true); }
    catch (e) { setError(applyServerErrors(e, setFieldError)); }
  });

  const hasDetails = site.email || site.phone || site.whatsapp || site.address;
  return (
    <>
      <PageHeader title="Contact us">Customer support, corporate enquiries and engineer questions all start here.</PageHeader>
      <div className="container-x grid gap-12 py-14 lg:grid-cols-[1.2fr_0.8fr]">
        {done ? (
          <Alert kind="success">Thanks, your message has been received. We will reply by email.</Alert>
        ) : (
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            {error && <Alert>{error}</Alert>}
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Full name" error={errors.name as any} htmlFor="name"><input id="name" className="input" autoComplete="name" {...register('name')} /></Field>
              <Field label="Email" error={errors.email as any} htmlFor="email"><input id="email" type="email" className="input" autoComplete="email" {...register('email')} /></Field>
              <Field label="Phone (optional)" error={errors.phone as any} htmlFor="phone"><input id="phone" type="tel" className="input" autoComplete="tel" placeholder="0712 345 678" {...register('phone')} /></Field>
              <Field label="Topic" htmlFor="topic">
                <select id="topic" className="input" {...register('topic')}>
                  <option value="SUPPORT">Customer support</option><option value="CORPORATE">Corporate or maintenance package</option>
                  <option value="ENGINEER">Engineer application</option><option value="OTHER">Something else</option>
                </select>
              </Field>
            </div>
            <Field label="How can we help?" error={errors.message as any} htmlFor="message"><textarea id="message" rows={6} className="input" {...register('message')} /></Field>
            <button className="btn-primary" disabled={isSubmitting}>{isSubmitting ? 'Sending...' : 'Send message'}</button>
          </form>
        )}
        <aside className="h-fit rounded-xl2 bg-mist p-7">
          <h2 className="text-xl font-bold">Other ways to reach us</h2>
          {hasDetails ? (
            <ul className="mt-4 space-y-3">
              {site.email && <li><a className="font-semibold text-electric hover:underline" href={`mailto:${site.email}`}>{site.email}</a></li>}
              {site.phone && <li><a className="font-semibold text-electric hover:underline" href={`tel:${site.phone.replace(/\s/g, '')}`}>{site.phone}</a></li>}
              {site.whatsapp && <li><a className="font-semibold text-electric hover:underline" href={`https://wa.me/${site.whatsapp}`} target="_blank" rel="noreferrer">Chat on WhatsApp</a></li>}
              {site.address && <li>{site.address}</li>}
            </ul>
          ) : <p className="mt-3">Use the form and we will reply by email.</p>}
        </aside>
      </div>
    </>
  );
}
