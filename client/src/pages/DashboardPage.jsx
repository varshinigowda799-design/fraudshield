import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  DollarSign,
  Flame,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import axiosClient from '../api/axiosClient';
import StatCard from '../components/common/StatCard';
import RiskBadge from '../components/common/RiskBadge';
import StatusBadge from '../components/common/StatusBadge';
import { formatCurrency, formatDateTime, formatShortDate } from '../utils/formatters';

const RISK_COLORS = {
  Low: '#10b981',
  Medium: '#f97316',
  High: '#ef4444',
};

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const loadDashboard = useCallback(async () => {
    try {
      setError('');
      const res = await axiosClient.get('/analytics/dashboard');
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load dashboard telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(6)].map((_, idx) => (
            <div key={idx} className="h-28 rounded-2xl bg-slate-900/70 border border-slate-800" />
          ))}
        </div>
        <div className="h-80 rounded-2xl bg-slate-900/70 border border-slate-800" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-card p-6 text-center space-y-3">
        <p className="text-red-400 text-sm">{error}</p>
        <button type="button" onClick={loadDashboard} className="btn-secondary">
          Retry
        </button>
      </div>
    );
  }

  const summary = data?.summary || {};
  const riskDist = data?.riskDistribution || [];
  const dailyActivity = (data?.dailyActivity || []).map((item) => ({
    ...item,
    label: formatShortDate(item.date),
  }));
  const recentSuspicious = data?.recentSuspiciousTransactions || [];
  const latestAlerts = data?.latestAlerts || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white">Real-Time Risk Overview</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Live metrics computed from MongoDB transaction logs and explainable scoring rules.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={loadDashboard} className="btn-secondary text-xs py-2">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => navigate('/transactions')}
            className="btn-primary text-xs py-2"
          >
            Manage Transactions
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 6 Dynamic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <StatCard
          title="Total Transactions"
          value={summary.totalTransactions ?? 0}
          subtitle="All analyzed financial events"
          icon={Activity}
          accent="blue"
        />
        <StatCard
          title="Safe Transactions"
          value={summary.safeTransactions ?? 0}
          subtitle="Low risk score (0–29)"
          icon={ShieldCheck}
          accent="green"
        />
        <StatCard
          title="Suspicious Transactions"
          value={summary.suspiciousTransactions ?? 0}
          subtitle="Medium & High risk flagged items"
          icon={AlertTriangle}
          accent="orange"
        />
        <StatCard
          title="High-Risk Transactions"
          value={summary.highRiskTransactions ?? 0}
          subtitle="Score 60–100 triggering alerts"
          icon={Flame}
          accent="red"
        />
        <StatCard
          title="Confirmed Fraud Cases"
          value={summary.confirmedFraudCases ?? 0}
          subtitle="Verified by analyst investigation"
          icon={ShieldAlert}
          accent="red"
        />
        <StatCard
          title="Total Transaction Amount"
          value={formatCurrency(summary.totalTransactionAmount)}
          subtitle={`${summary.openAlertsCount ?? 0} open / investigating alerts`}
          icon={DollarSign}
          accent="violet"
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="glass-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h4 className="text-sm font-semibold text-white">Daily Transaction Activity</h4>
              <p className="text-xs text-slate-400">Safe vs suspicious volume by date</p>
            </div>
          </div>
          <div className="h-72">
            {dailyActivity.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                No transaction activity recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyActivity} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="safeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="suspGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b1329',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="safeCount"
                    name="Safe (Low Risk)"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    fill="url(#safeGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="suspiciousCount"
                    name="Suspicious (Med/High)"
                    stroke="#ef4444"
                    strokeWidth={2}
                    fill="url(#suspGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="glass-card p-5">
          <h4 className="text-sm font-semibold text-white">Fraud Risk Distribution</h4>
          <p className="text-xs text-slate-400 mb-3">Breakdown across risk classifications</p>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={riskDist}
                  dataKey="count"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={4}
                >
                  {riskDist.map((entry) => (
                    <Cell key={entry.level} fill={RISK_COLORS[entry.level] || '#64748b'} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0b1329',
                    borderColor: '#334155',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2 mt-2">
            {riskDist.map((item) => (
              <div
                key={item.level}
                className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800/80"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: RISK_COLORS[item.level] }}
                  />
                  <span className="text-slate-300 font-medium">{item.name}</span>
                </div>
                <span className="font-mono font-semibold text-white">{item.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Row: Recent Suspicious Transactions + Latest Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="glass-card p-5 xl:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h4 className="text-sm font-semibold text-white">Recent Suspicious Transactions</h4>
              <p className="text-xs text-slate-400">Medium & High risk transactions requiring attention</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/transactions')}
              className="text-xs font-medium text-violet-400 hover:text-violet-300"
            >
              View all →
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 pr-4">Transaction</th>
                  <th className="py-2.5 pr-4">Customer</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Risk</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {recentSuspicious.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No suspicious transactions found.
                    </td>
                  </tr>
                ) : (
                  recentSuspicious.map((tx) => (
                    <tr key={tx._id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 pr-4">
                        <div className="font-mono font-semibold text-slate-200">
                          {tx.transactionId}
                        </div>
                        <div className="text-[11px] text-slate-400">{tx.location}</div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-slate-300">{tx.customerId}</td>
                      <td className="py-3 pr-4 font-semibold text-white">
                        {formatCurrency(tx.amount)}
                      </td>
                      <td className="py-3 pr-4">
                        <RiskBadge level={tx.riskLevel} score={tx.riskScore} />
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={tx.status} />
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => navigate(`/investigations/${tx._id}`)}
                          className="text-violet-400 hover:text-violet-300 font-medium"
                        >
                          Investigate
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="glass-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h4 className="text-sm font-semibold text-white">Latest Security Alerts</h4>
              <p className="text-xs text-slate-400">Auto-generated for high-risk events</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/alerts')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              All alerts →
            </button>
          </div>

          <div className="space-y-3">
            {latestAlerts.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-8">No alerts generated yet.</p>
            ) : (
              latestAlerts.map((alert) => (
                <div
                  key={alert._id}
                  onClick={() =>
                    navigate(
                      alert.transaction?._id
                        ? `/investigations/${alert.transaction._id}`
                        : '/alerts'
                    )
                  }
                  className="p-3.5 rounded-xl bg-[#070d1d] border border-slate-800/80 hover:border-violet-500/40 cursor-pointer transition space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-white">
                      {alert.alertId}
                    </span>
                    <StatusBadge status={alert.status} />
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-2">
                    {alert.reasons?.[0] || 'High-risk pattern detected'}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {alert.customerId} •{' '}
                      {alert.transaction?.amount ? formatCurrency(alert.transaction.amount) : ''}
                    </span>
                    <span>{formatDateTime(alert.createdAt)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
