import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const links: [string, string][] = [['/admin', 'Dashboard'], ['/admin/jobs', 'Jobs'], ['/admin/engineers', 'Engineers'], ['/admin/clients', 'Customers'], ['/admin/disputes', 'Disputes and reviews'], ['/admin/finance', 'Finance'], ['/admin/reports', 'Reports'], ['/admin/config', 'Services and settings']];

export default function AdminShell() {
  const { user } = useAuth();
  const all = user?.role === 'SUPER_ADMIN' ? [...links, ['/admin/audit', 'Audit log'] as [string, string]] : links;
  return (
    <>
      <nav aria-label="Administration" className="border-b border-line bg-white">
        <div className="container-x flex gap-1 overflow-x-auto py-2">
          {all.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/admin'} className={({ isActive }) => `whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold ${isActive ? 'bg-navy-900 text-white' : 'text-navy-900 hover:bg-mist'}`}>{label}</NavLink>
          ))}
        </div>
      </nav>
      <Outlet />
    </>
  );
}
