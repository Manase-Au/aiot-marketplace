import { Link } from 'react-router-dom';
import { Building2, GraduationCap, Hotel, HeartPulse, Landmark, Store } from 'lucide-react';
import { PageHeader } from '../components/ui';

const audiences = [
  [Store, 'Small and medium businesses'], [GraduationCap, 'Schools'], [Hotel, 'Hotels'],
  [HeartPulse, 'Hospitals and clinics'], [Building2, 'Office buildings and property managers'], [Landmark, 'Institutions and multi-branch organisations'],
] as const;

export default function Corporate() {
  return (
    <>
      <PageHeader title="Corporate solutions">One account for every branch: verified engineers, agreed pricing and a clear record of all work done.</PageHeader>
      <div className="container-x py-16">
        <h2 className="text-2xl font-extrabold">Built for organisations like yours</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {audiences.map(([Icon, label]) => (
            <li key={label} className="flex items-center gap-3 rounded-xl2 border border-line p-5"><Icon className="text-electric" size={24} /><span className="font-semibold text-navy-900">{label}</span></li>
          ))}
        </ul>
        <div className="mt-14 grid gap-12 md:grid-cols-2">
          <section>
            <h2 className="text-2xl font-extrabold">What a corporate account includes</h2>
            <ul className="mt-4 list-disc space-y-2 pl-5">
              <li>Company profile with KRA PIN and registration details</li>
              <li>Several authorised staff members on one account</li>
              <li>Multiple branches and service locations</li>
              <li>Job tracking and transaction history across all sites</li>
              <li>Invoices and monthly service reports</li>
              <li>A dedicated support contact</li>
            </ul>
          </section>
          <section>
            <h2 className="text-2xl font-extrabold">Maintenance agreements</h2>
            <p className="mt-4">Prefer planned support to emergency call-outs? Ask for a monthly or annual maintenance agreement. Billing terms are agreed with A-IOT for your organisation, so they do not have to follow the standard deposit model.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/register" className="btn-primary">Create a business account</Link>
              <Link to="/contact" className="btn-outline">Request a maintenance package</Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
