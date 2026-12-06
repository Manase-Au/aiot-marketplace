import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, MapPin, ShieldCheck } from 'lucide-react';
import { serviceCategories } from '../lib/services';
import { site } from '../lib/site';

const stages = ['Request sent', 'Quote approved', 'Deposit confirmed', 'Engineer assigned', 'Work completed'];

function JobTicket() {
  return (
    <div className="relative w-full max-w-md rounded-xl2 border border-white/15 bg-white p-6 text-left shadow-2xl shadow-black/30" aria-label="Example of a job being tracked on A-IOT">
      <div className="flex items-center justify-between border-b border-dashed border-line pb-4">
        <div>
          <p className="text-xs text-slate-500">Example job</p>
          <p className="font-display text-xl font-bold text-navy-900">AIOT-2026-000142</p>
        </div>
        <span className="rounded-full bg-cyan-100 px-3 py-1 text-xs font-semibold text-navy-900">In progress</span>
      </div>
      <dl className="mt-4 space-y-3 text-sm">
        <div className="flex gap-3"><dt className="w-20 shrink-0 text-slate-500">Issue</dt><dd className="font-medium text-navy-900">CCTV: 3 of 8 cameras offline</dd></div>
        <div className="flex gap-3"><dt className="w-20 shrink-0 text-slate-500">Location</dt><dd className="flex items-center gap-1 font-medium text-navy-900"><MapPin size={14} className="text-electric" />Kilimani, Nairobi</dd></div>
        <div className="flex gap-3"><dt className="w-20 shrink-0 text-slate-500">Engineer</dt><dd className="flex items-center gap-1 font-medium text-navy-900"><BadgeCheck size={16} className="text-electric" />Verified, CCTV specialist</dd></div>
      </dl>
      <ol className="mt-5 space-y-2">
        {stages.map((s, i) => (
          <li key={s} className="stage flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold" style={{ animationDelay: `${0.5 + i * 0.45}s` }}>
            <span className="grid h-5 w-5 place-items-center rounded-full bg-white/25 text-[11px]">{i + 1}</span>{s}
          </li>
        ))}
      </ol>
    </div>
  );
}

const steps = [
  ['Describe the problem', 'Choose the service, tell us what is wrong, add photos or video and pin the location.'],
  ['Receive a quotation', 'We assess the request and send an itemised quote covering labour, materials and transport.'],
  ['Approve and pay a deposit', 'Accept the quote and pay the deposit by M-Pesa or card. Work is only scheduled once the payment is confirmed.'],
  ['Meet your engineer', 'A verified engineer with the right specialisation is assigned and you can see their profile and rating.'],
  ['Follow the job', 'Track status from en route to completed, and message the engineer through the platform.'],
  ['Confirm, pay the balance, review', 'Check the completion report, confirm the work, pay the remainder and rate the engineer.'],
];

const faqs = [
  ['How does the deposit work?', 'After you accept a quotation you pay a deposit set by A-IOT as a percentage of the quote. The engineer is not dispatched until that payment has been confirmed by the payment provider. The balance is due after you confirm the work is complete.'],
  ['How can I pay?', 'M-Pesa is the primary method. Cards and other methods are offered through approved payment gateways. A-IOT never stores your card details.'],
  ['How are engineers verified?', 'Every engineer submits identification, certificates and, where relevant, professional licences. An A-IOT administrator reviews them before the engineer can receive any job.'],
  ['What if the work is not done properly?', 'Report it from your job page. Your complaint is reviewed by an administrator, the engineer can respond, and a refund can be approved in full or in part depending on the findings and the refund policy.'],
  ['Will the engineer see my personal details straight away?', 'No. Engineers only see your contact details and exact location after a job has been assigned to them and the assignment is authorised.'],
  ['Where do you operate?', 'We are starting in Nairobi and are building the platform to cover all 47 counties.'],
];

export default function Home() {
  return (
    <>
      {/* Hero */}
      <section className="bg-navy-900 text-white">
        <div className="container-x grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <h1 className="text-[2.6rem] font-extrabold leading-[1.05] text-white sm:text-6xl">Expert Technical Support, Wherever You Need It.</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
              Connect with qualified and verified engineers for reliable IT, networking, security and technical services. Submit your issue, get an expert assigned and enjoy professional service with accountability.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/register" className="btn-primary px-7 uppercase tracking-wide">Find an engineer <ArrowRight size={18} /></Link>
              <Link to="/become-an-engineer" className="btn border border-white/30 px-7 uppercase tracking-wide text-white hover:bg-white/10">Become an engineer</Link>
            </div>
          </div>
          <div className="flex justify-center lg:justify-end"><JobTicket /></div>
        </div>
      </section>

      {/* Service request entry point */}
      <section className="border-b border-line bg-mist" aria-labelledby="start-request">
        <div className="container-x py-10">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="start-request" className="text-2xl font-bold">What needs fixing?</h2>
              <p className="mt-1">Pick a service to see what we cover, then create a free account to submit your request.</p>
            </div>
            <Link to="/register" className="btn-dark shrink-0">Start a service request</Link>
          </div>
          <div className="mt-6 flex flex-wrap gap-2.5">
            {serviceCategories.map((c) => (
              <Link key={c.slug} to={`/services/${c.slug}`} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:border-electric hover:text-electric">{c.name}</Link>
            ))}
          </div>
        </div>
      </section>

      {/* Services */}
      <section className="container-x py-20" aria-labelledby="services-h">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="services-h" className="text-3xl font-extrabold sm:text-4xl">Technical services for homes, businesses and institutions</h2>
            <p className="mt-4 max-w-md">From a single faulty camera to a multi-branch network, there is an engineer with the right skills for it.</p>
            <Link to="/services" className="mt-6 inline-flex items-center gap-2 font-semibold text-electric hover:underline">See all services <ArrowRight size={16} /></Link>
          </div>
          <ul className="divide-y divide-line border-y border-line">
            {serviceCategories.map((c) => (
              <li key={c.slug}>
                <Link to={`/services/${c.slug}`} className="group flex items-start justify-between gap-6 py-5">
                  <div>
                    <h3 className="text-lg font-bold group-hover:text-electric">{c.name}</h3>
                    <p className="mt-1 text-[0.95rem]">{c.summary}</p>
                  </div>
                  <ArrowRight size={18} className="mt-1.5 shrink-0 text-slate-400 group-hover:text-electric" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it works - a genuine sequence, so numbered */}
      <section className="bg-mist py-20" aria-labelledby="how-h">
        <div className="container-x">
          <h2 id="how-h" className="max-w-2xl text-3xl font-extrabold sm:text-4xl">How A-IOT works</h2>
          <ol className="mt-12 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map(([title, body], i) => (
              <li key={title} className="flex gap-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-navy-900 font-display text-sm font-bold text-white">{i + 1}</span>
                <div><h3 className="text-lg font-bold">{title}</h3><p className="mt-1.5 text-[0.95rem]">{body}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Why A-IOT */}
      <section className="container-x py-20" aria-labelledby="why-h">
        <h2 id="why-h" className="max-w-2xl text-3xl font-extrabold sm:text-4xl">Why choose A-IOT</h2>
        <div className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2">
          {[
            ['Verified before they work', 'No engineer receives a job until an administrator has reviewed their documents and approved them.'],
            ['Pricing you agree up front', 'You see an itemised quotation first. Extra work needs your approval before it is charged.'],
            ['Payments you can trace', 'Every payment is confirmed by the payment provider and recorded, so you always know what was paid and why.'],
            ['Someone is accountable', 'If something goes wrong, you can open a dispute and an A-IOT administrator investigates.'],
          ].map(([t, b]) => (
            <div key={t} className="border-l-4 border-cyan pl-5"><h3 className="text-xl font-bold">{t}</h3><p className="mt-2">{b}</p></div>
          ))}
        </div>
      </section>

      {/* Verification */}
      <section className="bg-navy-900 py-20 text-white" aria-labelledby="verify-h">
        <div className="container-x grid gap-12 lg:grid-cols-2">
          <div>
            <h2 id="verify-h" className="text-3xl font-extrabold text-white sm:text-4xl">How we verify our engineers</h2>
            <p className="mt-4 max-w-md text-slate-300">Anyone can apply. Only engineers who pass review can take jobs, and their ratings from completed work stay visible.</p>
            <Link to="/become-an-engineer" className="btn-light mt-7">How engineers join</Link>
          </div>
          <ul className="space-y-4">
            {['National ID or passport checked against the application', 'Academic and professional certificates reviewed', 'Professional licences recorded where the trade requires them', 'Experience and references collected', 'Approval by an A-IOT administrator before any assignment', 'Suspension if standards slip, based on reviews and disputes'].map((t) => (
              <li key={t} className="flex items-start gap-3"><ShieldCheck size={22} className="mt-0.5 shrink-0 text-cyan" /><span>{t}</span></li>
            ))}
          </ul>
        </div>
      </section>

      {/* Featured services */}
      <section className="container-x py-20" aria-labelledby="featured-h">
        <h2 id="featured-h" className="text-3xl font-extrabold sm:text-4xl">Popular requests</h2>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {[
            ['CCTV installation and repair', 'security-surveillance', 'Cameras, DVR/NVR setup and remote viewing for homes and businesses.'],
            ['Office networking and Wi-Fi', 'networking-infrastructure', 'Cabling, switches and Wi-Fi that reach every desk.'],
            ['Laptop and desktop repair', 'computer-hardware', 'Diagnosis, repair and upgrades by technicians who come to you.'],
          ].map(([t, slug, b]) => (
            <Link key={slug} to={`/services/${slug}`} className="group rounded-xl2 bg-electric-100 p-7 transition-colors hover:bg-electric hover:text-white">
              <h3 className="text-xl font-bold group-hover:text-white">{t}</h3>
              <p className="mt-3 text-[0.95rem] group-hover:text-white/90">{b}</p>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-electric group-hover:text-white">Request this <ArrowRight size={15} /></span>
            </Link>
          ))}
        </div>
      </section>

      {/* Testimonials: hidden until real, permissioned quotes are added to lib/site.ts */}
      {site.testimonials.length > 0 && (
        <section className="bg-mist py-20" aria-labelledby="testi-h">
          <div className="container-x">
            <h2 id="testi-h" className="text-3xl font-extrabold sm:text-4xl">What customers say</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {site.testimonials.map((t) => (
                <figure key={t.name} className="rounded-xl2 bg-white p-6"><blockquote>{t.quote}</blockquote><figcaption className="mt-4 text-sm font-semibold text-navy-900">{t.name}, {t.role}</figcaption></figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Corporate */}
      <section className="container-x pb-20" aria-labelledby="corp-h">
        <div className="grid items-center gap-8 rounded-xl2 bg-navy-800 p-8 text-white sm:p-12 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <h2 id="corp-h" className="text-3xl font-extrabold text-white">Technical support for organisations with more than one site</h2>
            <p className="mt-4 text-slate-300">Schools, hotels, clinics, offices and property managers can manage branches, authorised staff, invoices and monthly or annual maintenance agreements from one account.</p>
          </div>
          <div className="flex lg:justify-end"><Link to="/corporate" className="btn-light">Explore corporate solutions</Link></div>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-mist py-20" aria-labelledby="faq-h">
        <div className="container-x max-w-3xl">
          <h2 id="faq-h" className="text-3xl font-extrabold sm:text-4xl">Frequently asked questions</h2>
          <div className="mt-8 divide-y divide-line border-y border-line">
            {faqs.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-lg font-bold text-navy-900">{q}<span className="text-electric transition-transform group-open:rotate-45" aria-hidden="true">+</span></summary>
                <p className="mt-3 pr-8">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Contact */}
      <section className="container-x py-16" aria-labelledby="contact-h">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 id="contact-h" className="text-2xl font-bold">Questions before you start?</h2>
            <p className="mt-1">{[site.email, site.phone].filter(Boolean).join('  |  ') || 'Send us a message and we will get back to you.'}</p>
          </div>
          <div className="flex gap-3">
            <Link to="/contact" className="btn-primary">Contact us</Link>
            {site.whatsapp && <a href={`https://wa.me/${site.whatsapp}`} className="btn-outline" target="_blank" rel="noreferrer">WhatsApp</a>}
          </div>
        </div>
      </section>
    </>
  );
}
