import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  ShieldAlert,
  UserCheck,
  SearchCheck,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/common/RiskBadge';
import StatusBadge from '../components/common/StatusBadge';
import { formatCurrency, formatDateTime } from '../utils/formatters';

const ALERT_STATUSES = ['Open', 'Investigating', 'Confirmed Fraud', 'False Positive', 'Resolved'];

export default function AlertsPage() {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();

  const [alerts, setAlerts] = useState([]);
  const [analysts, setAnalysts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');

  const [filters, setFilters] = useState({
    search: '',
    severity: '',
    status: '',
    page: 1,
  });

  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page: filters.page, limit: 10 };
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.severity) params.severity = filters.severity;
      if (filters.status) params.status = filters.status;

      const res = await axiosClient.get('/alerts', { params });
      setAlerts(res.data.data || []);
      setPagination(res.data.pagination || { page: 1, total: 0, totalPages: 1 });
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Failed to load alerts.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  useEffect(() => {
    axiosClient
      .get('/auth/analysts')
      .then((res) => setAnalysts(res.data.data || []))
      .catch(() => {});
  }, []);

  const handleStatusChange = async (alertId, nextStatus) => {
    try {
      const res = await axiosClient.patch(`/alerts/${alertId}/status`, { status: nextStatus });
      setFeedback(res.data.message);
      window.dispatchEvent(new Event('fraudshield:refresh-notifications'));
      fetchAlerts();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Failed to update alert status.');
    }
  };

  const handleAssign = async (alertId, assigneeId) => {
    try {
      const res = await axiosClient.patch(`/alerts/${alertId}/assign`, {
        assignedTo: assigneeId || null,
      });
      setFeedback(res.data.message);
      fetchAlerts();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Failed to assign alert.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white">Fraud Alert Queue</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Triage high-risk security alerts, assign investigators, and update case disposition.
          </p>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="glass-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value, page: 1 }))}
            placeholder="Search alert ID, customer, transaction ID, reason..."
            className="input-dark pl-10"
          />
        </div>

        <select
          value={filters.severity}
          onChange={(e) => setFilters((p) => ({ ...p, severity: e.target.value, page: 1 }))}
          className="input-dark"
          aria-label="Filter by severity"
        >
          <option value="">All Severities</option>
          <option value="High">High Severity</option>
          <option value="Medium">Medium Severity</option>
          <option value="Low">Low Severity</option>
        </select>

        <select
          value={filters.status}
          onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value, page: 1 }))}
          className="input-dark"
          aria-label="Filter by alert status"
        >
          <option value="">All Alert Statuses</option>
          {ALERT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setFilters({ search: '', severity: '', status: '', page: 1 })}
          className="btn-secondary"
        >
          <RotateCcw className="h-4 w-4" />
          Reset
        </button>
      </div>

      {/* Alerts List */}
      <div className="space-y-3">
        {loading ? (
          <div className="glass-card p-10 text-center text-sm text-slate-400">
            Loading fraud alerts...
          </div>
        ) : alerts.length === 0 ? (
          <div className="glass-card p-10 text-center text-sm text-slate-400">
            No alerts matched your filters.
          </div>
        ) : (
          alerts.map((alert) => (
            <div
              key={alert._id}
              className="glass-card p-5 hover:border-slate-700 transition space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                    <ShieldAlert className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-white">{alert.alertId}</span>
                      <RiskBadge level={alert.severity} score={alert.riskScore} />
                      <StatusBadge status={alert.status} />
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Created {formatDateTime(alert.createdAt)} • Customer{' '}
                      <span className="font-mono text-slate-200">{alert.customerId}</span>
                      {alert.transaction && (
                        <>
                          {' '}
                          • Tx{' '}
                          <span className="font-mono text-violet-300">
                            {alert.transaction.transactionId}
                          </span>{' '}
                          ({formatCurrency(alert.transaction.amount)} • {alert.transaction.location})
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {isAdmin ? (
                    <select
                      value={alert.assignedTo?._id || ''}
                      onChange={(e) => handleAssign(alert._id, e.target.value)}
                      className="rounded-xl bg-[#070d1d] border border-slate-700 px-3 py-1.5 text-xs text-slate-200"
                      aria-label="Assign analyst"
                    >
                      <option value="">Unassigned</option>
                      {analysts.map((a) => (
                        <option key={a._id} value={a._id}>
                          {a.name} ({a.role})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleAssign(alert._id, user?.id)}
                      className="btn-secondary py-1.5 px-3 text-xs"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {alert.assignedTo?._id === user?.id
                        ? 'Assigned to You'
                        : alert.assignedTo
                        ? `Owner: ${alert.assignedTo.name}`
                        : 'Assign to Me'}
                    </button>
                  )}

                  <select
                    value={alert.status}
                    onChange={(e) => handleStatusChange(alert._id, e.target.value)}
                    className="rounded-xl bg-[#070d1d] border border-slate-700 px-3 py-1.5 text-xs text-slate-200"
                    aria-label="Update alert status"
                  >
                    {ALERT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>

                  {alert.transaction?._id && (
                    <button
                      type="button"
                      onClick={() => navigate(`/investigations/${alert.transaction._id}`)}
                      className="btn-primary py-1.5 px-3 text-xs"
                    >
                      <SearchCheck className="h-3.5 w-3.5" />
                      Investigate
                    </button>
                  )}
                </div>
              </div>

              {alert.reasons?.length > 0 && (
                <div className="rounded-xl bg-[#070d1d] border border-slate-800/80 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1.5">
                    Triggered Risk Indicators
                  </p>
                  <ul className="space-y-1 text-xs text-slate-300 list-disc list-inside">
                    {alert.reasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>
          Page <strong className="text-white">{pagination.page}</strong> of{' '}
          <strong className="text-white">{pagination.totalPages}</strong> ({pagination.total} alerts)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pagination.page <= 1}
            onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </button>
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
