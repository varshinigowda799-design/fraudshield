import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Navbar from './Navbar';

const routeTitles = {
  '/': 'Security Operations Dashboard',
  '/transactions': 'Transaction Monitoring & Management',
  '/alerts': 'Fraud Alert Management',
  '/investigations': 'Investigation Center',
  '/analytics': 'Fraud Risk Analytics',
  '/team': 'Team & Role Management',
  '/settings': 'Admin Fraud Rule Configuration',
};

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const baseRoute = location.pathname.startsWith('/investigations')
    ? '/investigations'
    : location.pathname;
  const pageTitle = routeTitles[baseRoute] || 'FraudShield Console';

  return (
    <div className="min-h-screen bg-[#060b19] text-slate-100 flex">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Navbar onMenuClick={() => setMobileOpen(true)} pageTitle={pageTitle} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
