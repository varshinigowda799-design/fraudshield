export default function RiskBadge({ level, score }) {
  const styles = {
    High: 'bg-red-500/15 text-red-400 border-red-500/35',
    Medium: 'bg-orange-500/15 text-orange-400 border-orange-500/35',
    Low: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
  };

  const dotColors = {
    High: 'bg-red-400',
    Medium: 'bg-orange-400',
    Low: 'bg-emerald-400',
  };

  const badgeStyle = styles[level] || styles.Low;
  const dotStyle = dotColors[level] || dotColors.Low;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${badgeStyle}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
      <span>{level || 'Low'}</span>
      {score !== undefined && score !== null && (
        <span className="font-mono opacity-85">({score})</span>
      )}
    </span>
  );
}
