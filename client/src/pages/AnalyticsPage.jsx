import { useState, useEffect, useCallback } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { RefreshCw, Globe, Smartphone, ShieldAlert, CheckCircle2, AlertTriangle } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import StatCard from '../components/common/StatCard';
import { formatCurrency, formatShortDate } from '../utils/formatters';

const RISK_COLORS = {
  Low: '#10b981',
  Medium: '#f97316',
  High: '#ef4444',
};

const SAFE_VS_SUSPICIOUS_COLORS = ['#10b981', '#ef4444'];

export default function AnalyticsPage() {
  const [range, setRange] = useState('30d');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axiosClient.get('/analytics/overview', { params: { range } });
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const dailyTrends = (data?.dailyTrends || []).map((item) => ({
    ...item,
    label: formatShortDate(item.date),
  }));

  const riskDistribution = data?.riskDistribution || [];
  const safeVsSuspicious = data?.safeVsSuspicious || [];
  const amountAnalysisByType = data?.amountAnalysisByType || [];
  const alertResolutionStats = data?.alertResolutionStats || [];
  const ruleTriggers = data?.ruleTriggers || [];
  const ruleSummary = data?.ruleSummary || {};
  const outcomeSummary = data?.outcomeSummary || {};
  const rulePerformanceOverTime = (data?.rulePerformanceOverTime || []).map((item) => ({
    ...item,
    label: formatShortDate(item.date),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white">Fraud Risk Analytics</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Database-driven visual intelligence powered by MongoDB aggregation pipelines.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {['7d', '30d', '90d', 'all'].map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setRange(opt)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                range === opt
                  ? 'bg-violet-600/25 text-white border-violet-500/50'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              {opt === 'all' ? 'All Time' : opt.toUpperCase()}
            </button>
          ))}
          <button type="button" onClick={fetchAnalytics} className="btn-secondary py-1.5 px-3 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-pulse">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-80 rounded-2xl bg-slate-900/70 border border-slate-800" />
          ))}
        </div>
      ) : (
        <>
          {/* Rule Performance & Outcome Distinction KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <StatCard
              title="Impossible Travel"
              value={ruleSummary.impossibleTravelCount ?? 0}
              subtitle="Geo-velocity rule triggers"
              icon={Globe}
              accent="red"
            />
            <StatCard
              title="Shared Device"
              value={ruleSummary.sharedDeviceCount ?? 0}
              subtitle="Multi-account device triggers"
              icon={Smartphone}
              accent="orange"
            />
            <StatCard
              title="Shared IP Signal"
              value={ruleSummary.sharedIpCount ?? 0}
              subtitle="Contextual shared IP hits"
              icon={AlertTriangle}
              accent="blue"
            />
            <StatCard
              title="Total Alerts vs Fraud"
              value={`${outcomeSummary.totalAlerts ?? 0} / ${outcomeSummary.confirmedFraudTransactions ?? 0}`}
              subtitle="Generated alerts vs confirmed fraud"
              icon={ShieldAlert}
              accent="violet"
            />
            <StatCard
              title="False Positives"
              value={outcomeSummary.falsePositiveOutcomes ?? 0}
              subtitle="Alerts cleared after investigation"
              icon={CheckCircle2}
              accent="green"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 1. Daily Transaction Trends */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Daily Transaction Trends</h4>
            <p className="text-xs text-slate-400 mb-4">Transaction volume and count over time</p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrends}>
                  <defs>
                    <linearGradient id="trendAmt" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    formatter={(val, name) =>
                      name === 'Total Amount ($)' ? formatCurrency(val) : val
                    }
                    contentStyle={{
                      backgroundColor: '#0b1329',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="totalAmount"
                    name="Total Amount ($)"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                    fill="url(#trendAmt)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 2. Fraud Cases by Date */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Fraud Cases by Date</h4>
            <p className="text-xs text-slate-400 mb-4">
              High-risk flags vs confirmed fraud cases per day
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyTrends}>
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
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="highRiskCount" name="High Risk" fill="#f97316" radius={[6, 6, 0, 0]} />
                  <Bar
                    dataKey="confirmedFraudCount"
                    name="Confirmed Fraud"
                    fill="#ef4444"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 3. Risk-Level Distribution */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Risk-Level Distribution</h4>
            <p className="text-xs text-slate-400 mb-4">Low, Medium, and High risk classification</p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={riskDistribution}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={92}
                    paddingAngle={4}
                  >
                    {riskDistribution.map((entry) => (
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
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 4. Safe vs Suspicious Transactions */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Safe vs Suspicious Transactions</h4>
            <p className="text-xs text-slate-400 mb-4">
              Low-risk baseline versus medium/high-risk detections
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={safeVsSuspicious}
                    dataKey="count"
                    nameKey="category"
                    cx="50%"
                    cy="50%"
                    outerRadius={92}
                    paddingAngle={4}
                  >
                    {safeVsSuspicious.map((entry, idx) => (
                      <Cell
                        key={entry.category}
                        fill={SAFE_VS_SUSPICIOUS_COLORS[idx % SAFE_VS_SUSPICIOUS_COLORS.length]}
                      />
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
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 5. Transaction Amount Analysis */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Transaction Amount Analysis</h4>
            <p className="text-xs text-slate-400 mb-4">
              Total and average USD volume by transaction type
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={amountAnalysisByType}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="transactionType" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    formatter={(val) => formatCurrency(val)}
                    contentStyle={{
                      backgroundColor: '#0b1329',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="totalAmount"
                    name="Total Volume ($)"
                    fill="#3b82f6"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="avgAmount"
                    name="Avg Amount ($)"
                    fill="#8b5cf6"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 6. Alert Resolution Statistics */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Alert Resolution Statistics</h4>
            <p className="text-xs text-slate-400 mb-4">
              Distribution of security alerts across investigation workflow states
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={alertResolutionStats} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                  <YAxis type="category" dataKey="status" stroke="#94a3b8" fontSize={11} width={105} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b1329',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Alerts" fill="#7c3aed" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 7. Fraud Rule Trigger Performance */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Fraud Rule Trigger Performance</h4>
            <p className="text-xs text-slate-400 mb-4">
              Total triggers, confirmed fraud outcomes, and cleared false positives per rule
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ruleTriggers} layout="vertical" margin={{ left: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                  <YAxis type="category" dataKey="ruleCode" stroke="#94a3b8" fontSize={10} width={125} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b1329',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="count" name="Total Triggers" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                  <Bar
                    dataKey="confirmedFraudOutcomes"
                    name="Confirmed Fraud"
                    fill="#ef4444"
                    radius={[0, 4, 4, 0]}
                  />
                  <Bar
                    dataKey="falsePositiveOutcomes"
                    name="Cleared / False Positive"
                    fill="#10b981"
                    radius={[0, 4, 4, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 8. Advanced Rule Performance Over Time */}
          <div className="glass-card p-5">
            <h4 className="text-sm font-semibold text-white">Rule Performance Over Time</h4>
            <p className="text-xs text-slate-400 mb-4">
              Daily triggers for Impossible Travel, Shared Device, Shared IP, and baseline rules
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rulePerformanceOverTime}>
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
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="impossibleTravel"
                    name="Impossible Travel"
                    stackId="rules"
                    fill="#ef4444"
                  />
                  <Bar
                    dataKey="sharedDevice"
                    name="Shared Device"
                    stackId="rules"
                    fill="#f97316"
                  />
                  <Bar
                    dataKey="sharedIp"
                    name="Shared IP"
                    stackId="rules"
                    fill="#3b82f6"
                  />
                  <Bar
                    dataKey="otherRules"
                    name="Core Rules"
                    stackId="rules"
                    fill="#8b5cf6"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
        </>
      )}
    </div>
  );
}
