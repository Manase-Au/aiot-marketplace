import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { serviceCategories } from '../lib/services';
import { PageHeader } from '../components/ui';

export function ServicesIndex() {
  return (
    <>
      <PageHeader title="Services">Seven service areas, each handled by engineers whose specialisations have been reviewed.</PageHeader>
      <div className="container-x py-14">
        <ul className="grid gap-x-12 md:grid-cols-2">
          {serviceCategories.map((c) => (
            <li key={c.slug} className="border-b border-line py-7">
              <Link to={`/services/${c.slug}`} className="group block">
                <h2 className="text-xl font-bold group-hover:text-electric">{c.name}</h2>
                <p className="mt-2">{c.summary}</p>
                <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-electric">View service <ArrowRight size={15} /></span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function ServiceDetail() {
  const { slug } = useParams();
  const c = serviceCategories.find((s) => s.slug === slug);
  if (!c) return <Navigate to="/services" replace />;
  return (
    <>
      <PageHeader title={c.name}>{c.summary}</PageHeader>
      <div className="container-x grid gap-12 py-14 lg:grid-cols-[1.2fr_0.8fr]">
        <section>
          <h2 className="text-2xl font-extrabold">What we can help with</h2>
          <ul className="mt-5 space-y-3">
            {c.tasks.map((t) => <li key={t} className="flex gap-3"><Check size={20} className="mt-0.5 shrink-0 text-electric" />{t}</li>)}
          </ul>
        </section>
        <aside className="h-fit rounded-xl2 bg-mist p-7">
          <h2 className="text-xl font-bold">Who does the work</h2>
          <p className="mt-2">{c.engineers}, verified by A-IOT before they can take jobs.</p>
          <Link to="/register" className="btn-primary mt-6 w-full">Request this service</Link>
          <p className="mt-3 text-sm text-slate-500">Create a free account to describe your issue and receive a quotation.</p>
        </aside>
      </div>
      <div className="container-x pb-16"><Link to="/services" className="font-semibold text-electric hover:underline">All services</Link></div>
    </>
  );
}
