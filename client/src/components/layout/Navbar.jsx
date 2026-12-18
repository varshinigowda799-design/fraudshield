import { Menu, Shield } from 'lucide-react';
import NotificationBell from './NotificationBell';
import { useAuth } from '../../context/AuthContext';

export default function Navbar({ onMenuClick, pageTitle }) {
  const { user } = useAuth();

  return (
    <header className="h-16 px-4 sm:px-6 bg-[#090f22]/90 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between sticky top-0 z-30">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          className="lg:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-white">{pageTitle}</h2>
          <p className="hidden sm:block text-[11px] text-slate-400">
            Explainable Rule-Based Risk Scoring Engine • Active Monitoring
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">
          <Shield className="h-3.5 w-3.5" />
          <span>SOC Engine Online</span>
        </div>

        <NotificationBell />

        <div className="hidden sm:flex items-center gap-2.5 pl-2 border-l border-slate-800">
          <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-xs font-bold text-white">
            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold text-slate-200 leading-tight">{user?.name}</p>
            <p className="text-[11px] text-slate-400 capitalize leading-tight">{user?.role}</p>
          </div>
        </div>
      </div>
    </header>
  );
}
