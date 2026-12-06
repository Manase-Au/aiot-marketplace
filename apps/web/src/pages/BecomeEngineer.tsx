import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui';

const blocks: [string, string[]][] = [
  ['Who can join', ['Independent technicians and engineers working in IT, networking, security, telecoms, audiovisual or building technology.', 'You work for yourself or are free to take independent jobs.', 'You can serve at least one area in Kenya.']],
  ['What you will need', ['A national ID or passport.', 'Academic and professional certificates for your trade.', 'Professional licences, if your specialisation requires one.', 'Details of your experience and two or more references.']],
  ['How verification works', ['Apply online and upload your documents.', 'An A-IOT administrator reviews your application. They may ask for more information.', 'Once approved, your account becomes active and you can be assigned jobs.']],
  ['How jobs are assigned', ['Jobs are matched to your specialisation, location, availability and workload.', 'You get a notification and respond within the response period set by A-IOT.', 'Customer contact details are shared only after the job is assigned to you.']],
  ['How you earn', ['The customer pays a deposit before you are dispatched, and the balance when the work is confirmed.', 'A-IOT deducts a platform commission and you see your net earnings per job.', 'Payouts are marked as paid only after settlement is confirmed.']],
  ['Your responsibilities', ['Do the work you quoted, safely and on time.', 'Get customer approval before any extra charges.', 'Submit a completion report with before and after photos.', 'Treat customers and their property with respect.']],
];

export default function BecomeEngineer() {
  return (
    <>
      <PageHeader title="Grow your technical business with A-IOT">We send verified, paying customers to qualified engineers. You focus on the work.</PageHeader>
      <div className="container-x py-16">
        <div className="grid gap-x-14 gap-y-12 md:grid-cols-2">
          {blocks.map(([title, items]) => (
            <section key={title}>
              <h2 className="text-2xl font-extrabold">{title}</h2>
              <ul className="mt-4 list-disc space-y-2 pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul>
            </section>
          ))}
        </div>
        <div className="mt-14 rounded-xl2 bg-navy-900 p-8 text-white sm:p-10">
          <h2 className="text-2xl font-extrabold text-white">Ready to apply?</h2>
          <p className="mt-2 max-w-xl text-slate-300">The application takes about ten minutes. You can upload your documents right after you register.</p>
          <Link to="/register/engineer" className="btn-primary mt-6">Register as an engineer</Link>
        </div>
      </div>
    </>
  );
}
