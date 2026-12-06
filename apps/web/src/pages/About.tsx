import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui';

export default function About() {
  return (
    <>
      <PageHeader title="Technical help should be easy to find and safe to trust">
        A-IOT Technologies Limited is a Kenya-based marketplace that connects people and organisations with qualified, verified and independent technical engineers.
      </PageHeader>
      <div className="container-x grid max-w-4xl gap-14 py-16">
        <section>
          <h2 className="text-2xl font-extrabold">The problem we solve</h2>
          <p className="mt-3 max-w-2xl leading-relaxed">When a camera system fails, the network goes down or a server stops responding, most people rely on a recommendation and hope. Skill levels vary, prices are unclear and there is rarely anyone to turn to if the work is poor. Skilled engineers have the opposite problem: they do good work but struggle to find a steady stream of customers they can trust to pay.</p>
        </section>
        <div className="grid gap-10 md:grid-cols-2">
          <section><h2 className="text-2xl font-extrabold">Our mission</h2><p className="mt-3 leading-relaxed">To make professional technical support dependable for every home, business and institution in Kenya, with clear pricing and a named, qualified engineer on every job.</p></section>
          <section><h2 className="text-2xl font-extrabold">Our vision</h2><p className="mt-3 leading-relaxed">To be the most trusted technical services marketplace in Kenya, then across East Africa.</p></section>
        </div>
        <section>
          <h2 className="text-2xl font-extrabold">Our commitment</h2>
          <p className="mt-3 max-w-2xl leading-relaxed">We act as the accountable party between customers and engineers. We verify who does the work, agree the price before it starts, record every payment, and investigate when something goes wrong.</p>
        </section>
        <section>
          <h2 className="text-2xl font-extrabold">Verification and quality assurance</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5">
            <li>Engineers submit identification, certificates and, where applicable, professional licences.</li>
            <li>An administrator reviews every application before an engineer can take a job.</li>
            <li>Customers rate every completed job on competence, professionalism, punctuality and communication.</li>
            <li>Disputes are investigated by A-IOT, and engineers can be suspended when standards are not met.</li>
          </ul>
        </section>
        <div className="flex flex-wrap gap-3"><Link to="/register" className="btn-primary">Find an engineer</Link><Link to="/become-an-engineer" className="btn-outline">Become an engineer</Link></div>
      </div>
    </>
  );
}
