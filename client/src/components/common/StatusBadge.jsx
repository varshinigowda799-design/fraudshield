export default function StatusBadge({ status }) {
  const styles = {
    Approved: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    Cleared: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    Resolved: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    'False Positive': 'bg-sky-500/15 text-sky-400 border-sky-500/30',
    'Under Review': 'bg-orange-500/15 text-orange-400 border-orange-500/30',
    Investigating: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    Open: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    Flagged: 'bg-red-500/15 text-red-400 border-red-500/35',
    Blocked: 'bg-red-600/20 text-red-300 border-red-500/40',
    'Confirmed Fraud': 'bg-rose-600/20 text-rose-300 border-rose-500/45',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium border whitespace-nowrap ${
        styles[status] || 'bg-slate-800 text-slate-300 border-slate-700'
      }`}
    >
      {status}
    </span>
  );
}
