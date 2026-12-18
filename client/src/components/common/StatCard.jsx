export default function StatCard({ title, value, subtitle, icon: Icon, accent = 'violet' }) {
  const accentMap = {
    violet: 'from-violet-600/20 to-blue-600/10 text-violet-400 border-violet-500/25',
    blue: 'from-blue-600/20 to-cyan-600/10 text-blue-400 border-blue-500/25',
    green: 'from-emerald-600/20 to-teal-600/10 text-emerald-400 border-emerald-500/25',
    orange: 'from-orange-600/20 to-amber-600/10 text-orange-400 border-orange-500/25',
    red: 'from-red-600/20 to-rose-600/10 text-red-400 border-red-500/25',
  };

  return (
    <div className="glass-card p-5 hover:border-slate-700 transition-all duration-200 hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{title}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-white">{value}</p>
          {subtitle && <p className="mt-1.5 text-xs text-slate-400">{subtitle}</p>}
        </div>
        {Icon && (
          <div
            className={`h-11 w-11 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0 ${
              accentMap[accent] || accentMap.violet
            }`}
          >
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </div>
  );
}
