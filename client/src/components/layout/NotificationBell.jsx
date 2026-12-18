import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ShieldAlert, ArrowUpRight } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import RiskBadge from '../common/RiskBadge';

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [recentAlerts, setRecentAlerts] = useState([]);
  const dropdownRef = useRef(null);
  const navigate = useNavigate();

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await axiosClient.get('/alerts/notifications');
      setUnreadCount(res.data.data.unreadCount || 0);
      setRecentAlerts(res.data.data.recentAlerts || []);
    } catch {
      // Silent fail during background polling
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
    const intervalId = setInterval(fetchNotifications, 15000);
    const handleRefreshEvent = () => fetchNotifications();
    window.addEventListener('fraudshield:refresh-notifications', handleRefreshEvent);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('fraudshield:refresh-notifications', handleRefreshEvent);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMarkRead = async (alertId) => {
    try {
      await axiosClient.patch(`/alerts/${alertId}/read`);
      fetchNotifications();
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await axiosClient.patch('/alerts/notifications/read-all');
      fetchNotifications();
    } catch {
      // ignore
    }
  };

  const handleInspect = async (alert) => {
    if (!alert.isRead) {
      await handleMarkRead(alert._id);
    }
    setOpen(false);
    if (alert.transaction?._id) {
      navigate(`/investigations/${alert.transaction._id}`);
    } else {
      navigate('/alerts');
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 hover:border-violet-500/50 text-slate-300 hover:text-white transition"
        aria-label="Security Notifications"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center shadow-lg shadow-red-500/40">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-3 w-80 sm:w-96 rounded-2xl bg-[#0b1329] border border-slate-800 shadow-2xl z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-red-400" />
              <span className="text-sm font-semibold text-white">Security Alerts</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                {unreadCount} unread
              </span>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-violet-400 hover:text-violet-300"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/70">
            {recentAlerts.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                No security alerts detected yet.
              </div>
            ) : (
              recentAlerts.map((alert) => (
                <div
                  key={alert._id}
                  onClick={() => handleInspect(alert)}
                  className={`p-3.5 cursor-pointer transition hover:bg-slate-800/50 ${
                    !alert.isRead ? 'bg-violet-500/5 border-l-2 border-l-red-500' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-200">
                      {alert.alertId} • {alert.customerId}
                    </span>
                    <RiskBadge level={alert.severity} score={alert.riskScore} />
                  </div>
                  <p className="mt-1 text-xs text-slate-300 line-clamp-2">
                    {alert.reasons?.[0] || 'High-risk transaction flagged for review.'}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {alert.transaction?.amount
                        ? formatCurrency(alert.transaction.amount)
                        : ''}{' '}
                      • {formatDateTime(alert.createdAt)}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-violet-400 font-medium">
                      Inspect <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-800 bg-[#080e1f] flex justify-between items-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/alerts');
              }}
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              View all fraud alerts →
            </button>
            <span className="text-[11px] text-slate-500">Auto-sync 15s</span>
          </div>
        </div>
      )}
    </div>
  );
}
