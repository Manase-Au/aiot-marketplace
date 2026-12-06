import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { site } from '../lib/site';

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="A-IOT home">
      <svg width="34" height="34" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill={light ? '#1F5BFF' : '#0A1A3F'} /><path d="M20 46 32 16l12 30" fill="none" stroke={light ? '#fff' : '#1F5BFF'} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="32" cy="38" r="4" fill="#18C6E6" /></svg>
      <span className={`font-display text-xl font-extrabold tracking-tight ${light ? 'text-white' : 'text-navy-900'}`}>A-IOT</span>
    </Link>
  );
}

const links = [
  { to: '/services', label: 'Services' },
  { to: '/corporate', label: 'Corporate' },
  { to: '/become-an-engineer', label: 'Become an engineer' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
];

function Header() {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const close = () => setOpen(false);
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `text-[0.95rem] font-semibold transition-colors ${isActive ? 'text-electric' : 'text-navy-900 hover:text-electric'}`;

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <div className="container-x flex h-[68px] items-center justify-between">
        <Logo />
        <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
          {links.map((l) => <NavLink key={l.to} to={l.to} className={linkClass}>{l.label}</NavLink>)}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          {user ? (
            <>
              <Link to="/dashboard" className="btn-outline !py-2">Dashboard</Link>
              <button onClick={logout} className="text-sm font-semibold text-navy-900 hover:text-electric">Sign out</button>
            </>
          ) : (
            <>
              <Link to="/login" className="text-[0.95rem] font-semibold text-navy-900 hover:text-electric">Sign in</Link>
              <Link to="/register" className="btn-primary !py-2">Find an engineer</Link>
            </>
          )}
        </div>
        <button className="rounded-lg p-2 text-navy-900 lg:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? 'Close menu' : 'Open menu'}>
          {open ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>
      {open && (
        <nav id="mobile-menu" className="border-t border-line bg-white lg:hidden" aria-label="Mobile">
          <div className="container-x flex flex-col gap-1 py-4">
            {links.map((l) => <NavLink key={l.to} to={l.to} onClick={close} className={({ isActive }) => `rounded-lg px-3 py-3 font-semibold ${isActive ? 'bg-electric-100 text-electric' : 'text-navy-900'}`}>{l.label}</NavLink>)}
            <div className="mt-3 flex flex-col gap-3 border-t border-line pt-4">
              {user ? (
                <>
                  <Link to="/dashboard" onClick={close} className="btn-outline">Dashboard</Link>
                  <button onClick={() => { close(); void logout(); }} className="btn-outline">Sign out</button>
                </>
              ) : (
                <>
                  <Link to="/register" onClick={close} className="btn-primary">Find an engineer</Link>
                  <Link to="/login" onClick={close} className="btn-outline">Sign in</Link>
                </>
              )}
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="bg-navy-950 text-slate-300">
      <div className="container-x grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo light />
          <p className="mt-4 max-w-xs text-sm leading-relaxed">{site.tagline}</p>
          <p className="mt-6 text-sm">{site.legalName}</p>
          {site.address && <p className="text-sm">{site.address}</p>}
        </div>
        <div>
          <h3 className="mb-3 font-display text-base text-white">For customers</h3>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:text-white" to="/services">Services</Link></li>
            <li><Link className="hover:text-white" to="/corporate">Corporate solutions</Link></li>
            <li><Link className="hover:text-white" to="/register">Create an account</Link></li>
            <li><Link className="hover:text-white" to="/login">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="mb-3 font-display text-base text-white">For engineers</h3>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:text-white" to="/become-an-engineer">Become an engineer</Link></li>
            <li><Link className="hover:text-white" to="/register/engineer">Apply now</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="mb-3 font-display text-base text-white">Company</h3>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:text-white" to="/about">About A-IOT</Link></li>
            <li><Link className="hover:text-white" to="/contact">Contact us</Link></li>
            {site.email && <li><a className="hover:text-white" href={`mailto:${site.email}`}>{site.email}</a></li>}
            {site.phone && <li><a className="hover:text-white" href={`tel:${site.phone.replace(/\s/g, '')}`}>{site.phone}</a></li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container-x flex flex-col gap-2 py-5 text-xs text-slate-400 sm:flex-row sm:justify-between">
          <span>© {new Date().getFullYear()} {site.legalName}. All rights reserved.</span>
          <span>Nairobi, Kenya</span>
        </div>
      </div>
    </footer>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <Header />
      <main id="main" className="flex-1"><Outlet /></main>
      <Footer />
    </div>
  );
}
