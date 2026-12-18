import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  SearchCheck,
  AlertTriangle,
  ShieldCheck,
  History,
  FileText,
  Send,
  UserCheck,
  Info,
  Globe,
  Share2,
  Network,
  Clock,
  Download,
} from 'lucide-react';
import axiosClient from '../api/axiosClient';
import RiskBadge from '../components/common/RiskBadge';
import StatusBadge from '../components/common/StatusBadge';
import DeviceSharingTimeline from '../components/investigations/DeviceSharingTimeline';
import FraudNetworkGraph from '../components/investigations/FraudNetworkGraph';
import { formatCurrency, formatDateTime } from '../utils/formatters';

const DECISIONS = ['Pending', 'Confirmed Fraud', 'False Positive', 'Escalated', 'Cleared'];

export default function InvestigationPage() {
  const { transactionId } = useParams();
  const navigate = useNavigate();

  const [queue, setQueue] = useState([]);
  const [selectedId, setSelectedId] = useState(transactionId || '');
  const [caseData, setCaseData] = useState(null);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadingCase, setLoadingCase] = useState(false);

  const [notes, setNotes] = useState('');
  const [decision, setDecision] = useState('Pending');
  const [actionType, setActionType] = useState('Decision');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (transactionId) {
      setSelectedId(transactionId);
    }
  }, [transactionId]);

  const fetchQueue = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const res = await axiosClient.get('/investigations/queue');
      const items = res.data.data || [];
      setQueue(items);
      if (!transactionId && items.length > 0) {
        setSelectedId((prev) => prev || items[0]._id);
      }
    } catch {
      // handled gracefully
    } finally {
      setLoadingQueue(false);
    }
  }, [transactionId]);

  const fetchCaseDetails = useCallback(async (id) => {
    if (!id) return;
    setLoadingCase(true);
    try {
      const res = await axiosClient.get(`/investigations/${id}`);
      setCaseData(res.data.data);
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Unable to load investigation case.');
    } finally {
      setLoadingCase(false);
    }
  }, []);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  useEffect(() => {
    if (selectedId) {
      fetchCaseDetails(selectedId);
    }
  }, [selectedId, fetchCaseDetails]);

  const handleSelectCase = (id) => {
    setSelectedId(id);
    setFeedback('');
    navigate(`/investigations/${id}`, { replace: true });
  };

  const handleSubmitInvestigation = async (e) => {
    e.preventDefault();
    if (!selectedId || notes.trim().length < 3) {
      setFeedback('Please enter investigation notes (minimum 3 characters).');
      return;
    }

    setSubmitting(true);
    setFeedback('');
    try {
      const res = await axiosClient.post(`/investigations/${selectedId}/logs`, {
        actionType,
        decision,
        notes: notes.trim(),
      });
      setFeedback(res.data.message || 'Investigation log saved.');
      setNotes('');
      window.dispatchEvent(new Event('fraudshield:refresh-notifications'));
      await Promise.all([fetchCaseDetails(selectedId), fetchQueue()]);
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Failed to record investigation action.');
    } finally {
      setSubmitting(false);
    }
  };

  const tx = caseData?.transaction;
  const alert = caseData?.alert;
  const baseline = caseData?.customerBaseline;
  const networkContext = caseData?.networkContext;
  const customerHistory = caseData?.customerHistory || [];
  const logs = caseData?.logs || [];

  const hasCoordinates =
    tx?.latitude !== null &&
    tx?.latitude !== undefined &&
    tx?.longitude !== null &&
    tx?.longitude !== undefined;
  const geoRule = tx?.triggeredRules?.find((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL');
  const sharedDeviceRule = tx?.triggeredRules?.find((r) => r.ruleCode === 'SHARED_DEVICE');
  const sharedIpRule = tx?.triggeredRules?.find((r) => r.ruleCode === 'SHARED_IP');

  const riskBarColor =
    tx?.riskLevel === 'High'
      ? 'bg-red-500'
      : tx?.riskLevel === 'Medium'
      ? 'bg-orange-500'
      : 'bg-emerald-500';

  const handleExportPdf = async () => {
    if (!tx?._id) return;
    try {
      const res = await axiosClient.get(`/investigations/${tx._id}/export/pdf`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `FraudShield_Report_${tx.transactionId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setFeedback('PDF investigation report downloaded.');
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Failed to export PDF report.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-xl font-bold text-white">Fraud Investigation Center</h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Inspect triggered rule indicators, compare customer baselines, and record analyst decisions.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Case Queue Sidebar */}
        <div className="glass-card p-4 xl:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <SearchCheck className="h-4 w-4 text-violet-400" />
              Suspicious Case Queue ({queue.length})
            </h4>
          </div>

          <div className="max-h-[600px] overflow-y-auto space-y-2 pr-1">
            {loadingQueue ? (
              <p className="text-xs text-slate-400 py-6 text-center">Loading cases...</p>
            ) : queue.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No flagged or medium/high-risk transactions in queue.
              </p>
            ) : (
              queue.map((item) => {
                const isSelected = item._id === selectedId;
                return (
                  <button
                    key={item._id}
                    type="button"
                    onClick={() => handleSelectCase(item._id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition ${
                      isSelected
                        ? 'bg-violet-600/15 border-violet-500/50'
                        : 'bg-[#070d1d] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-white">
                        {item.transactionId}
                      </span>
                      <RiskBadge level={item.riskLevel} score={item.riskScore} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-300">
                      <span className="font-mono">{item.customerId}</span>
                      <span className="font-semibold text-white">{formatCurrency(item.amount)}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                      <StatusBadge status={item.status} />
                      <span>{item.investigationLogCount} logs</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Main Investigation Workspace */}
        <div className="xl:col-span-8 space-y-5">
          {feedback && (
            <div className="px-4 py-3 rounded-xl bg-violet-500/10 border border-violet-500/30 text-xs text-violet-200">
              {feedback}
            </div>
          )}

          {loadingCase ? (
            <div className="glass-card p-10 text-center text-sm text-slate-400">
              Loading investigation dossier...
            </div>
          ) : !tx ? (
            <div className="glass-card p-10 text-center text-sm text-slate-400">
              Select a transaction from the queue to begin investigation.
            </div>
          ) : (
            <>
              {/* Case Summary & Risk Score Meter */}
              <div className="glass-card p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h4 className="font-mono text-lg font-bold text-white">{tx.transactionId}</h4>
                      <RiskBadge level={tx.riskLevel} score={tx.riskScore} />
                      <StatusBadge status={tx.status} />
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Customer <span className="font-mono text-slate-200">{tx.customerId}</span> •{' '}
                      {formatDateTime(tx.timestamp)} • {tx.location}
                    </p>
                  </div>
                  <div className="text-left sm:text-right space-y-2">
                    <div>
                      <p className="text-xs text-slate-400">Transaction Amount</p>
                      <p className="text-2xl font-bold text-white">{formatCurrency(tx.amount)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportPdf}
                      className="btn-secondary py-1.5 px-3 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export PDF Report
                    </button>
                  </div>
                </div>

                {/* Risk Score Bar */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-400">Explainable Rule-Based Risk Score</span>
                    <span className="font-mono font-bold text-white">{tx.riskScore} / 100</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${riskBarColor}`}
                      style={{ width: `${tx.riskScore}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                    <Info className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                    <span>
                      Automated rules flag suspicious patterns for human verification — final fraud determination rests with the investigator.
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Type</span>
                    <span className="font-semibold text-white">{tx.transactionType}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Device ID</span>
                    <span className="font-mono text-white">{tx.deviceId}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">IP Address</span>
                    <span className="font-mono text-white">{tx.ipAddress || 'N/A'}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Coordinates</span>
                    <span className="font-mono text-white">
                      {hasCoordinates
                        ? `${Number(tx.latitude).toFixed(3)}, ${Number(tx.longitude).toFixed(3)}`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 col-span-2 sm:col-span-1">
                    <span className="text-slate-400 block">Linked Alert</span>
                    <span className="font-mono text-violet-300">
                      {alert ? `${alert.alertId} (${alert.status})` : 'None'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Geo-Velocity & Cross-Account Network Signals */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-card p-5 space-y-2.5">
                  <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Globe className="h-4 w-4 text-amber-400" />
                    Geo-Velocity / Travel Analysis
                  </h4>
                  {geoRule ? (
                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-red-300">Impossible Travel Triggered</span>
                        <span className="font-mono font-bold text-red-300">+{geoRule.points} pts</span>
                      </div>
                      <p className="text-slate-300">{geoRule.description}</p>
                      {geoRule.details && (
                        <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-300 font-mono">
                          {geoRule.details.previousTransactionId && (
                            <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                              Prev Tx: {geoRule.details.previousTransactionId}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                            Distance: {geoRule.details.distanceKm} km
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                            Time Gap: {geoRule.details.elapsedMinutes} min
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                            Speed:{' '}
                            {geoRule.details.speedKmh !== null
                              ? `${geoRule.details.speedKmh} km/h`
                              : 'Instantaneous'}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 text-xs text-slate-400">
                      {hasCoordinates
                        ? 'Coordinates recorded. Travel speed from prior geo-located activity is within normal limits.'
                        : 'No latitude/longitude coordinates provided for this transaction; geo-velocity check skipped safely.'}
                    </div>
                  )}
                </div>

                <div className="glass-card p-5 space-y-2.5">
                  <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Share2 className="h-4 w-4 text-blue-400" />
                    Shared Device & IP Indicators
                  </h4>
                  <div className="space-y-2 text-xs">
                    <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-slate-400 block">
                          Device <span className="font-mono text-slate-200">{tx.deviceId}</span> ({networkContext?.deviceWindowHours ?? 168}h)
                        </span>
                        <span className="text-slate-300">
                          {networkContext?.sharedDeviceAccounts?.length > 0
                            ? `Shared with: ${networkContext.sharedDeviceAccounts.join(', ')}`
                            : 'Unique to this customer in lookback window'}
                        </span>
                      </div>
                      {sharedDeviceRule && (
                        <span className="font-mono font-bold text-red-300 shrink-0">
                          +{sharedDeviceRule.points} pts
                        </span>
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-slate-400 block">
                          IP <span className="font-mono text-slate-200">{tx.ipAddress || 'N/A'}</span> ({networkContext?.ipWindowHours ?? 168}h)
                        </span>
                        <span className="text-slate-300">
                          {!tx.ipAddress
                            ? 'No IP recorded'
                            : networkContext?.sharedIpAccounts?.length > 0
                            ? `Shared with ${networkContext.sharedIpAccounts.length} other account(s) (low-weight signal)`
                            : 'Not observed on other accounts in lookback window'}
                        </span>
                      </div>
                      {sharedIpRule && (
                        <span className="font-mono font-bold text-orange-300 shrink-0">
                          +{sharedIpRule.points} pts
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Triggered Suspicious Indicators */}
              <div className="glass-card p-5 space-y-3">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-orange-400" />
                  Detected Suspicious Indicators
                </h4>
                {tx.triggeredRules?.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {tx.triggeredRules.map((rule, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl bg-red-500/5 border border-red-500/20 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">{rule.ruleName}</span>
                          <span className="font-mono text-xs font-bold text-red-400">
                            +{rule.points} pts
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">{rule.description}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-center gap-2 text-xs text-emerald-300">
                    <ShieldCheck className="h-4 w-4" />
                    <span>No suspicious rule triggers recorded for this transaction.</span>
                  </div>
                )}
              </div>

              {/* Device-Sharing Timeline */}
              <div className="glass-card p-5 space-y-4">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-violet-400" />
                  Device & IP Sharing Timeline
                </h4>
                <DeviceSharingTimeline
                  sharingTimeline={caseData?.sharingTimeline}
                  triggeredRules={tx.triggeredRules}
                />
              </div>

              {/* Interactive Fraud Network Visualization */}
              <div className="glass-card p-5 space-y-4">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Network className="h-4 w-4 text-blue-400" />
                  Fraud Relationship Network
                </h4>
                <FraudNetworkGraph networkGraph={caseData?.networkGraph} />
              </div>

              {/* Customer Baseline & History */}
              <div className="glass-card p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                    <History className="h-4 w-4 text-blue-400" />
                    Customer Historical Baseline ({tx.customerId})
                  </h4>
                  <span className="text-xs text-slate-400">
                    {baseline?.priorTransactionCount ?? 0} prior transactions recorded
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Historical Avg</span>
                    <span className="font-semibold text-white">
                      {formatCurrency(baseline?.averageAmount)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Historical Max</span>
                    <span className="font-semibold text-white">
                      {formatCurrency(baseline?.maxAmount)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Known Devices</span>
                    <span className="font-mono text-slate-200 truncate block">
                      {baseline?.knownDevices?.join(', ') || 'None'}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
                    <span className="text-slate-400 block">Known Locations</span>
                    <span className="text-slate-200 truncate block">
                      {baseline?.knownLocations?.join(', ') || 'None'}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                        <th className="py-2 pr-3">ID</th>
                        <th className="py-2 pr-3">Amount</th>
                        <th className="py-2 pr-3">Location</th>
                        <th className="py-2 pr-3">Device</th>
                        <th className="py-2 pr-3">Risk</th>
                        <th className="py-2">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {customerHistory.slice(0, 8).map((hist) => (
                        <tr
                          key={hist._id}
                          className={hist._id === tx._id ? 'bg-violet-500/10' : 'hover:bg-slate-800/30'}
                        >
                          <td className="py-2 pr-3 font-mono text-slate-200">{hist.transactionId}</td>
                          <td className="py-2 pr-3 font-semibold text-white">
                            {formatCurrency(hist.amount)}
                          </td>
                          <td className="py-2 pr-3 text-slate-300">{hist.location}</td>
                          <td className="py-2 pr-3 font-mono text-slate-400">{hist.deviceId}</td>
                          <td className="py-2 pr-3">
                            <RiskBadge level={hist.riskLevel} score={hist.riskScore} />
                          </td>
                          <td className="py-2 text-slate-400 whitespace-nowrap">
                            {formatDateTime(hist.timestamp)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Record Investigation Action & Notes */}
              <div className="glass-card p-5 space-y-4">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <FileText className="h-4 w-4 text-violet-400" />
                  Record Investigation Notes & Decision
                </h4>

                <form onSubmit={handleSubmitInvestigation} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Action Type
                      </label>
                      <select
                        value={actionType}
                        onChange={(e) => setActionType(e.target.value)}
                        className="input-dark"
                      >
                        <option value="Decision">Final / Interim Decision</option>
                        <option value="Note">Investigation Note</option>
                        <option value="Status Change">Status Change</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Investigation Decision
                      </label>
                      <select
                        value={decision}
                        onChange={(e) => setDecision(e.target.value)}
                        className="input-dark"
                      >
                        {DECISIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Investigation Findings & Notes *
                    </label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      required
                      placeholder="Document cardholder outreach, device verification, or rationale for confirming fraud / false positive..."
                      className="input-dark"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button type="submit" disabled={submitting} className="btn-primary">
                      <Send className="h-4 w-4" />
                      {submitting ? 'Saving Log...' : 'Submit Investigation Log'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Investigation History Timeline */}
              <div className="glass-card p-5 space-y-4">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-emerald-400" />
                  Investigation Audit History ({logs.length})
                </h4>

                {logs.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No investigation logs recorded for this transaction yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {logs.map((entry) => (
                      <div
                        key={entry._id}
                        className="p-3.5 rounded-xl bg-[#070d1d] border border-slate-800 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white">
                              {entry.investigator?.name || 'System'}
                            </span>
                            <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                              {entry.investigator?.role || 'system'}
                            </span>
                            <span className="text-[11px] text-violet-300 font-medium">
                              {entry.actionType}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {entry.decision !== 'Pending' && <StatusBadge status={entry.decision} />}
                            <span className="text-[11px] text-slate-500">
                              {formatDateTime(entry.createdAt)}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-slate-300">{entry.notes}</p>
                        {entry.previousStatus &&
                          entry.newStatus &&
                          entry.previousStatus !== entry.newStatus && (
                            <p className="text-[11px] text-slate-400">
                              Status transition: <span className="text-slate-300">{entry.previousStatus}</span> →{' '}
                              <span className="text-violet-300 font-medium">{entry.newStatus}</span>
                            </p>
                          )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
