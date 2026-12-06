import { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import Home from './pages/Home';
import About from './pages/About';
import { ServiceDetail, ServicesIndex } from './pages/Services';
import BecomeEngineer from './pages/BecomeEngineer';
import Corporate from './pages/Corporate';
import Contact from './pages/Contact';
import Login from './pages/Login';
import RegisterClient from './pages/RegisterClient';
import RegisterEngineer from './pages/RegisterEngineer';
import { ForgotPassword, ResetPassword, VerifyEmail } from './pages/AccountPages';
import Dashboard from './pages/Dashboard';
import AdminEngineers from './pages/AdminEngineers';
import JobNew from './pages/JobNew';
import JobDetail from './pages/JobDetail';
import AdminJobs from './pages/AdminJobs';
import AdminJobDetail from './pages/AdminJobDetail';
import AdminFinance from './pages/AdminFinance';
import AdminShell from './components/AdminShell';
import AdminDashboard from './pages/AdminDashboard';
import AdminClients from './pages/AdminClients';
import AdminDisputes from './pages/AdminDisputes';
import AdminReports from './pages/AdminReports';
import AdminConfig from './pages/AdminConfig';
import AdminAudit from './pages/AdminAudit';

function Guard({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="container-x py-20">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  if (admin && !isAdmin) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="about" element={<About />} />
            <Route path="services" element={<ServicesIndex />} />
            <Route path="services/:slug" element={<ServiceDetail />} />
            <Route path="become-an-engineer" element={<BecomeEngineer />} />
            <Route path="corporate" element={<Corporate />} />
            <Route path="contact" element={<Contact />} />
            <Route path="login" element={<Login />} />
            <Route path="register" element={<RegisterClient />} />
            <Route path="register/engineer" element={<RegisterEngineer />} />
            <Route path="verify-email" element={<VerifyEmail />} />
            <Route path="forgot-password" element={<ForgotPassword />} />
            <Route path="reset-password" element={<ResetPassword />} />
            <Route path="dashboard" element={<Guard><Dashboard /></Guard>} />
            <Route path="jobs/new" element={<Guard><JobNew /></Guard>} />
            <Route path="jobs/:id" element={<Guard><JobDetail /></Guard>} />
            <Route element={<Guard admin><AdminShell /></Guard>}>
              <Route path="admin" element={<AdminDashboard />} />
              <Route path="admin/jobs" element={<AdminJobs />} />
              <Route path="admin/jobs/:id" element={<AdminJobDetail />} />
              <Route path="admin/engineers" element={<AdminEngineers />} />
              <Route path="admin/clients" element={<AdminClients />} />
              <Route path="admin/disputes" element={<AdminDisputes />} />
              <Route path="admin/finance" element={<AdminFinance />} />
              <Route path="admin/reports" element={<AdminReports />} />
              <Route path="admin/config" element={<AdminConfig />} />
              <Route path="admin/audit" element={<AdminAudit />} />
            </Route>
            <Route path="*" element={<div className="container-x py-24"><h1 className="text-3xl font-extrabold">Page not found</h1></div>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
