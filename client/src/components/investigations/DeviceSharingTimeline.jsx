import { Clock, Smartphone, Globe, AlertTriangle, Users } from 'lucide-react';
import RiskBadge from '../common/RiskBadge';
import StatusBadge from '../common/StatusBadge';
import { formatCurrency, formatDateTime } from '../../utils/formatters';

export default function DeviceSharingTimeline({
  sharingTimeline,
  triggeredRules = [],
  loading = false,
  error = '',
}) {
  if (loading) {
    return (
      <div className="p-4 rounded-xl bg-[#070d1d] border border-slate-800 text-xs text-slate-400 animate-pulse">
        Loading device & IP sharing timeline...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
        {error}
      </div>
    );
  }

  if (!sharingTimeline) {
    return (
      <div className="p-4 rounded-xl bg-[#070d1d] border border-slate-800 text-xs text-slate-400">
        No device or IP timeline data available for this transaction.
      </div>
    );
  }

  const deviceEvents = sharingTimeline.deviceEvents || [];
  const relatedDeviceAccounts = sharingTimeline.relatedCustomerAccounts || [];
  const sharedIp = sharingTimeline.sharedIp || {};
  const relatedIpAccounts = sharedIp.relatedCustomerAccounts || [];

  const relevantRules = (triggeredRules || []).filter((r) =>
    ['SHARED_DEVICE', 'SHARED_IP', 'NEW_DEVICE'].includes(r.ruleCode)
  );

  return (
    <div className="space-y-4">
      {/* Summary Header Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
          <span className="text-slate-400 flex items-center gap-1.5">
            <Smartphone className="h-3.5 w-3.5 text-violet-400" />
            Device ID
          </span>
          <span className="mt-1 block font-mono font-semibold text-white">
            {sharingTimeline.deviceId || 'N/A'}
          </span>
          <span className="text-[11px] text-slate-400">
            Window: {sharingTimeline.deviceWindowHours}h
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
          <span className="text-slate-400 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-blue-400" />
            Accounts Sharing Device
          </span>
          <span className="mt-1 block text-base font-bold text-white">
            {sharingTimeline.distinctAccountCount ?? 1}
          </span>
          <span className="text-[11px] text-slate-400 truncate block">
            {relatedDeviceAccounts.length > 0
              ? `Related: ${relatedDeviceAccounts.join(', ')}`
              : 'No other accounts observed'}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
          <span className="text-slate-400 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
            First & Last Observed
          </span>
          <span className="mt-1 block text-[11px] text-slate-200">
            First: {formatDateTime(sharingTimeline.firstObserved)}
          </span>
          <span className="block text-[11px] text-slate-400">
            Last: {formatDateTime(sharingTimeline.lastObserved)}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800">
          <span className="text-slate-400 flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5 text-orange-400" />
            Shared IP Context
          </span>
          <span className="mt-1 block font-mono font-semibold text-white">
            {sharedIp.ipAddress || 'Not provided'}
          </span>
          <span className="text-[11px] text-slate-400 truncate block">
            {!sharedIp.ipAddress
              ? 'No IP recorded'
              : relatedIpAccounts.length > 0
              ? `${sharedIp.distinctAccountCount} accounts (${relatedIpAccounts.join(', ')})`
              : 'Only this account in window'}
          </span>
        </div>
      </div>

      {/* Relevant Device / IP Risk Indicators */}
      {relevantRules.length > 0 && (
        <div className="space-y-2">
          {relevantRules.map((rule) => (
            <div
              key={rule.ruleCode}
              className={`p-3 rounded-xl border flex items-start justify-between gap-3 text-xs ${
                rule.ruleCode === 'SHARED_IP'
                  ? 'bg-orange-500/10 border-orange-500/25'
                  : 'bg-red-500/10 border-red-500/25'
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    rule.ruleCode === 'SHARED_IP' ? 'text-orange-400' : 'text-red-400'
                  }`}
                />
                <div>
                  <p className="font-semibold text-white">{rule.ruleName}</p>
                  <p className="text-slate-300 mt-0.5">{rule.description}</p>
                </div>
              </div>
              <span className="font-mono font-bold text-slate-100 shrink-0">
                +{rule.points} pts
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Chronological Device Activity Timeline Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/80 bg-[#070d1d]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-[#091023] text-[11px] uppercase tracking-wider text-slate-400">
              <th className="py-2.5 px-3">Timestamp</th>
              <th className="py-2.5 px-3">Customer</th>
              <th className="py-2.5 px-3">Transaction</th>
              <th className="py-2.5 px-3">IP & Location</th>
              <th className="py-2.5 px-3">Amount</th>
              <th className="py-2.5 px-3">Risk</th>
              <th className="py-2.5 px-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {deviceEvents.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-400">
                  No matching device activity recorded in the configured window.
                </td>
              </tr>
            ) : (
              deviceEvents.map((ev) => (
                <tr
                  key={ev._id || ev.transactionId}
                  className={
                    ev.isCurrentTransaction
                      ? 'bg-violet-500/15'
                      : ev.isOtherCustomer
                      ? 'bg-red-500/5 hover:bg-red-500/10'
                      : 'hover:bg-slate-800/35'
                  }
                >
                  <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                    {formatDateTime(ev.timestamp)}
                  </td>
                  <td className="py-2.5 px-3 font-mono">
                    <span className={ev.isOtherCustomer ? 'text-red-300 font-semibold' : 'text-slate-200'}>
                      {ev.customerId}
                    </span>
                    {ev.isOtherCustomer && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 text-[10px]">
                        Other Account
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-200">
                    {ev.transactionId}
                    {ev.isCurrentTransaction && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-200 text-[10px]">
                        Current
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-mono text-[11px] text-slate-300">
                      {ev.ipAddress || 'No IP'}
                    </div>
                    <div className="text-[11px] text-slate-400">{ev.location}</div>
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-white">
                    {formatCurrency(ev.amount)}
                  </td>
                  <td className="py-2.5 px-3">
                    <RiskBadge level={ev.riskLevel} score={ev.riskScore} />
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={ev.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
