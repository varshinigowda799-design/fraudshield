import { useNavigate } from 'react-router-dom';
import { ShieldCheck, SearchCheck, AlertTriangle, Globe, Share2 } from 'lucide-react';
import Modal from '../common/Modal';
import RiskBadge from '../common/RiskBadge';
import StatusBadge from '../common/StatusBadge';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

export default function TransactionDetailModal({ transaction, onClose }) {
  const navigate = useNavigate();

  if (!transaction) return null;

  const hasCoordinates =
    transaction.latitude !== null &&
    transaction.latitude !== undefined &&
    transaction.longitude !== null &&
    transaction.longitude !== undefined;

  const geoRule = transaction.triggeredRules?.find((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL');
  const sharedDeviceRule = transaction.triggeredRules?.find((r) => r.ruleCode === 'SHARED_DEVICE');
  const sharedIpRule = transaction.triggeredRules?.find((r) => r.ruleCode === 'SHARED_IP');

  return (
    <Modal
      isOpen={Boolean(transaction)}
      onClose={onClose}
      title={`Transaction ${transaction.transactionId}`}
      subtitle={`Customer ${transaction.customerId} • ${formatDateTime(transaction.timestamp)}`}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
            <p className="text-[11px] text-slate-400 uppercase">Amount</p>
            <p className="mt-1 text-lg font-bold text-white">{formatCurrency(transaction.amount)}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
            <p className="text-[11px] text-slate-400 uppercase">Risk Assessment</p>
            <div className="mt-1.5">
              <RiskBadge level={transaction.riskLevel} score={transaction.riskScore} />
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 col-span-2 sm:col-span-1">
            <p className="text-[11px] text-slate-400 uppercase">Status</p>
            <div className="mt-1.5">
              <StatusBadge status={transaction.status} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
            <span className="text-xs text-slate-400 block">Transaction Type</span>
            <span className="font-medium text-slate-100">{transaction.transactionType}</span>
          </div>
          <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
            <span className="text-xs text-slate-400 block">Location</span>
            <span className="font-medium text-slate-100">{transaction.location}</span>
          </div>
          <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
            <span className="text-xs text-slate-400 block">Device ID</span>
            <span className="font-mono text-xs text-slate-100">{transaction.deviceId}</span>
          </div>
          <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80">
            <span className="text-xs text-slate-400 block">IP Address</span>
            <span className="font-mono text-xs text-slate-100">
              {transaction.ipAddress || 'Not provided'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800/80 sm:col-span-2">
            <span className="text-xs text-slate-400 block">Coordinates (Lat / Lon)</span>
            <span className="font-mono text-xs text-slate-100">
              {hasCoordinates
                ? `${Number(transaction.latitude).toFixed(4)}, ${Number(transaction.longitude).toFixed(4)}`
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
                    ? `${geoRule.details.distanceKm} km in ${geoRule.details.elapsedMinutes} min`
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
                    ? `Device shared with ${sharedDeviceRule.details?.otherCustomerCount ?? 'multiple'} other account(s). `
                    : ''}
                  {sharedIpRule
                    ? `IP shared with ${sharedIpRule.details?.otherCustomerCount ?? 'multiple'} other account(s).`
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
          {transaction.triggeredRules?.length > 0 ? (
            <div className="space-y-2">
              {transaction.triggeredRules.map((rule, idx) => (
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

        <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} className="btn-secondary">
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              const id = transaction._id;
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
