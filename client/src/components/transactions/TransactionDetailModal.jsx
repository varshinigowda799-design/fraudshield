import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, SearchCheck, AlertTriangle, Globe, Share2, Network, Clock } from 'lucide-react';
import Modal from '../common/Modal';
import RiskBadge from '../common/RiskBadge';
import StatusBadge from '../common/StatusBadge';
import DeviceSharingTimeline from '../investigations/DeviceSharingTimeline';
import FraudNetworkGraph from '../investigations/FraudNetworkGraph';
import axiosClient from '../../api/axiosClient';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

export default function TransactionDetailModal({ transaction, onClose }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('overview');
  const [detailData, setDetailData] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    setActiveTab('overview');
    if (!transaction?._id) {
      setDetailData(null);
      return;
    }

    let cancelled = false;
    setLoadingDetails(true);
    setDetailError('');

    axiosClient
      .get(`/transactions/${transaction._id}`)
      .then((res) => {
        if (!cancelled) {
          setDetailData(res.data.data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDetailError(err.response?.data?.message || 'Unable to load sharing timeline.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDetails(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [transaction]);

  if (!transaction) return null;

  const tx = detailData?.transaction || transaction;
  const hasCoordinates =
    tx.latitude !== null &&
    tx.latitude !== undefined &&
    tx.longitude !== null &&
    tx.longitude !== undefined;

  const geoRule = tx.triggeredRules?.find((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL');
  const sharedDeviceRule = tx.triggeredRules?.find((r) => r.ruleCode === 'SHARED_DEVICE');
  const sharedIpRule = tx.triggeredRules?.find((r) => r.ruleCode === 'SHARED_IP');

  return (
    <Modal
      isOpen={Boolean(transaction)}
      onClose={onClose}
      maxWidth="max-w-4xl"
      title={`Transaction ${tx.transactionId}`}
      subtitle={`Customer ${tx.customerId} • ${formatDateTime(tx.timestamp)}`}
    >
      <div className="space-y-5">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activeTab === 'overview'
                ? 'bg-violet-600/25 text-white border-violet-500/50'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            Risk Breakdown
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activeTab === 'timeline'
                ? 'bg-violet-600/25 text-white border-violet-500/50'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Device & IP Timeline
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('network')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activeTab === 'network'
                ? 'bg-violet-600/25 text-white border-violet-500/50'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Fraud Network Graph
          </button>
        </div>

        {activeTab === 'overview' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
                <p className="text-[11px] text-slate-400 uppercase">Amount</p>
                <p className="mt-1 text-lg font-bold text-white">{formatCurrency(tx.amount)}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
                <p className="text-[11px] text-slate-400 uppercase">Risk Assessment</p>
                <div className="mt-1.5">
                  <RiskBadge level={tx.riskLevel} score={tx.riskScore} />
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 col-span-2 sm:col-span-1">
                <p className="text-[11px] text-slate-400 uppercase">Status</p>
                <div className="mt-1.5">
                  <StatusBadge status={tx.status} />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
                <span className="text-xs text-slate-400 block">Transaction Type</span>
                <span className="font-medium text-slate-100">{tx.transactionType}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
                <span className="text-xs text-slate-400 block">Location</span>
                <span className="font-medium text-slate-100">{tx.location}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
                <span className="text-xs text-slate-400 block">Device ID</span>
                <span className="font-mono text-xs text-slate-100">{tx.deviceId}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
                <span className="text-xs text-slate-400 block">IP Address</span>
                <span className="font-mono text-xs text-slate-100">
                  {tx.ipAddress || 'Not provided'}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80 sm:col-span-2">
                <span className="text-xs text-slate-400 block">Coordinates (Lat / Lon)</span>
                <span className="font-mono text-xs text-slate-100">
                  {hasCoordinates
                    ? `${Number(tx.latitude).toFixed(4)}, ${Number(tx.longitude).toFixed(4)}`
                    : 'Not provided (Geo-velocity safely skipped)'}
                </span>
              </div>
            </div>

            {(geoRule || sharedDeviceRule || sharedIpRule) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {geoRule && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                      <Globe className="h-4 w-4" />
                      <span>Geo-Velocity Alert (+{geoRule.points} pts)</span>
                    </div>
                    <p className="text-xs text-slate-300">
                      {geoRule.details?.distanceKm !== undefined
                        ? `${geoRule.details.distanceKm} km in ${geoRule.details.elapsedMinutes} min (${
                            geoRule.details.speedKmh !== null
                              ? `${geoRule.details.speedKmh} km/h`
                              : 'instantaneous'
                          })`
                        : geoRule.description}
                    </p>
                  </div>
                )}

                {(sharedDeviceRule || sharedIpRule) && (
                  <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-blue-300">
                      <Share2 className="h-4 w-4" />
                      <span>Cross-Account Sharing</span>
                    </div>
                    <p className="text-xs text-slate-300">
                      {sharedDeviceRule
                        ? `Device shared across ${sharedDeviceRule.details?.distinctAccountCount ?? 'multiple'} accounts. `
                        : ''}
                      {sharedIpRule
                        ? `IP shared across ${sharedIpRule.details?.distinctAccountCount ?? 'multiple'} accounts.`
                        : ''}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                Explainable Fraud Detection Breakdown
              </h4>
              {tx.triggeredRules?.length > 0 ? (
                <div className="space-y-2">
                  {tx.triggeredRules.map((rule, idx) => (
                    <div
                      key={`${rule.ruleCode}-${idx}`}
                      className="p-3 rounded-xl bg-red-500/5 border border-red-500/20 flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="h-4 w-4 text-orange-400 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm font-medium text-white">{rule.ruleName}</p>
                          <p className="text-xs text-slate-400 mt-0.5">{rule.description}</p>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold px-2 py-1 rounded-lg bg-red-500/15 text-red-300 shrink-0">
                        +{rule.points} pts
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-center gap-2.5 text-sm text-emerald-300">
                  <ShieldCheck className="h-5 w-5 shrink-0" />
                  <span>No suspicious rule indicators were triggered for this transaction.</span>
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'timeline' && (
          <DeviceSharingTimeline
            sharingTimeline={detailData?.sharingTimeline}
            triggeredRules={tx.triggeredRules}
            loading={loadingDetails}
            error={detailError}
          />
        )}

        {activeTab === 'network' && (
          <FraudNetworkGraph
            networkGraph={detailData?.networkGraph}
            loading={loadingDetails}
            error={detailError}
          />
        )}

        <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} className="btn-secondary">
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              const id = tx._id;
              onClose();
              navigate(`/investigations/${id}`);
            }}
            className="btn-primary"
          >
            <SearchCheck className="h-4 w-4" />
            Open in Investigation Center
          </button>
        </div>
      </div>
    </Modal>
  );
}
