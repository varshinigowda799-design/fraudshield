import { useState, useEffect, useCallback } from 'react';
import { Sliders, Save, RotateCcw, ShieldCheck, AlertTriangle } from 'lucide-react';
import axiosClient from '../api/axiosClient';

export default function SettingsPage() {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axiosClient.get('/settings');
      setSettings(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load fraud rule settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateField = (section, field, value) => {
    setSettings((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [field]: value,
      },
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    setError('');

    try {
      const payload = {
        highAmount: {
          enabled: Boolean(settings.highAmount.enabled),
          points: Number(settings.highAmount.points),
          multiplier: Number(settings.highAmount.multiplier),
          minThresholdWithHistory: Number(settings.highAmount.minThresholdWithHistory),
          extremeThresholdNoHistory: Number(settings.highAmount.extremeThresholdNoHistory),
        },
        rapidTransactions: {
          enabled: Boolean(settings.rapidTransactions.enabled),
          points: Number(settings.rapidTransactions.points),
          windowMinutes: Number(settings.rapidTransactions.windowMinutes),
          minPriorCountInWindow: Number(settings.rapidTransactions.minPriorCountInWindow),
        },
        newDevice: {
          enabled: Boolean(settings.newDevice.enabled),
          points: Number(settings.newDevice.points),
        },
        newLocation: {
          enabled: Boolean(settings.newLocation.enabled),
          points: Number(settings.newLocation.points),
        },
        unusualTime: {
          enabled: Boolean(settings.unusualTime.enabled),
          points: Number(settings.unusualTime.points),
          startHour: Number(settings.unusualTime.startHour),
          endHour: Number(settings.unusualTime.endHour),
        },
        impossibleTravel: {
          enabled: Boolean(settings.impossibleTravel.enabled),
          points: Number(settings.impossibleTravel.points),
          maxSpeedKmh: Number(settings.impossibleTravel.maxSpeedKmh),
          minDistanceKm: Number(settings.impossibleTravel.minDistanceKm),
          lookbackHours: Number(settings.impossibleTravel.lookbackHours),
        },
        sharedDevice: {
          enabled: Boolean(settings.sharedDevice.enabled),
          points: Number(settings.sharedDevice.points),
          lookbackHours: Number(settings.sharedDevice.lookbackHours),
          minDistinctAccounts: Number(settings.sharedDevice.minDistinctAccounts),
        },
        sharedIp: {
          enabled: Boolean(settings.sharedIp.enabled),
          points: Number(settings.sharedIp.points),
          rapidBurstPoints: Number(settings.sharedIp.rapidBurstPoints),
          lookbackHours: Number(settings.sharedIp.lookbackHours),
          minDistinctAccounts: Number(settings.sharedIp.minDistinctAccounts),
          burstWindowMinutes: Number(settings.sharedIp.burstWindowMinutes),
          burstMinDistinctAccounts: Number(settings.sharedIp.burstMinDistinctAccounts),
        },
      };

      const res = await axiosClient.put('/settings', payload);
      setSettings(res.data.data);
      setFeedback(res.data.message || 'Settings saved successfully.');
    } catch (err) {
      const apiErrors = err.response?.data?.errors;
      if (Array.isArray(apiErrors) && apiErrors.length > 0) {
        setError(apiErrors.map((item) => `${item.field}: ${item.message}`).join(' '));
      } else {
        setError(err.response?.data?.message || 'Failed to update settings.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      const res = await axiosClient.post('/settings/reset');
      setSettings(res.data.data);
      setFeedback(res.data.message || 'Settings reset to defaults.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reset settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="glass-card p-10 text-center text-sm text-slate-400">
        Loading fraud rule configuration...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white flex items-center gap-2">
            <Sliders className="h-5 w-5 text-violet-400" />
            Admin Fraud Rule Configuration
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure explainable detection rule weights, lookback windows, thresholds, and active toggles in MongoDB.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button type="button" onClick={handleReset} disabled={saving} className="btn-secondary text-xs">
            <RotateCcw className="h-4 w-4" />
            Reset Defaults
          </button>
          <button type="submit" disabled={saving} className="btn-primary text-xs">
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Geo-Velocity / Impossible Travel */}
        <div className="glass-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-white">Geo-Velocity / Impossible Travel</h4>
              <p className="text-xs text-slate-400">Haversine distance & travel speed check</p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.impossibleTravel.enabled}
                onChange={(e) => updateField('impossibleTravel', 'enabled', e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-violet-600"
              />
              Enabled
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Max Speed (km/h)</label>
              <input
                type="number"
                min="50"
                max="10000"
                value={settings.impossibleTravel.maxSpeedKmh}
                onChange={(e) => updateField('impossibleTravel', 'maxSpeedKmh', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Lookback Window (hrs)</label>
              <input
                type="number"
                min="1"
                max="720"
                value={settings.impossibleTravel.lookbackHours}
                onChange={(e) => updateField('impossibleTravel', 'lookbackHours', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Risk Points (0–100)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={settings.impossibleTravel.points}
                onChange={(e) => updateField('impossibleTravel', 'points', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Min Distance (km)</label>
              <input
                type="number"
                min="1"
                max="20000"
                value={settings.impossibleTravel.minDistanceKm}
                onChange={(e) => updateField('impossibleTravel', 'minDistanceKm', e.target.value)}
                className="input-dark"
              />
            </div>
          </div>
        </div>

        {/* Shared Device Detection */}
        <div className="glass-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-white">Shared Device Intelligence</h4>
              <p className="text-xs text-slate-400">Detect devices spanning multiple accounts</p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.sharedDevice.enabled}
                onChange={(e) => updateField('sharedDevice', 'enabled', e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-violet-600"
              />
              Enabled
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Lookback (hrs)</label>
              <input
                type="number"
                min="1"
                max="2160"
                value={settings.sharedDevice.lookbackHours}
                onChange={(e) => updateField('sharedDevice', 'lookbackHours', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Risk Points</label>
              <input
                type="number"
                min="0"
                max="100"
                value={settings.sharedDevice.points}
                onChange={(e) => updateField('sharedDevice', 'points', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Min Distinct Accts</label>
              <input
                type="number"
                min="2"
                max="50"
                value={settings.sharedDevice.minDistinctAccounts}
                onChange={(e) => updateField('sharedDevice', 'minDistinctAccounts', e.target.value)}
                className="input-dark"
              />
            </div>
          </div>
        </div>

        {/* Shared IP Intelligence */}
        <div className="glass-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-white">Shared IP Intelligence</h4>
              <p className="text-xs text-slate-400">
                Contextual weight capped at 29 so public/NAT IPs never prove fraud alone
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.sharedIp.enabled}
                onChange={(e) => updateField('sharedIp', 'enabled', e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-violet-600"
              />
              Enabled
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Lookback (hrs)</label>
              <input
                type="number"
                min="1"
                max="2160"
                value={settings.sharedIp.lookbackHours}
                onChange={(e) => updateField('sharedIp', 'lookbackHours', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Base Points (0–29)</label>
              <input
                type="number"
                min="0"
                max="29"
                value={settings.sharedIp.points}
                onChange={(e) => updateField('sharedIp', 'points', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Burst Points (0–29)</label>
              <input
                type="number"
                min="0"
                max="29"
                value={settings.sharedIp.rapidBurstPoints}
                onChange={(e) => updateField('sharedIp', 'rapidBurstPoints', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Min Distinct Accts</label>
              <input
                type="number"
                min="2"
                max="100"
                value={settings.sharedIp.minDistinctAccounts}
                onChange={(e) => updateField('sharedIp', 'minDistinctAccounts', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Burst Window (min)</label>
              <input
                type="number"
                min="1"
                max="1440"
                value={settings.sharedIp.burstWindowMinutes}
                onChange={(e) => updateField('sharedIp', 'burstWindowMinutes', e.target.value)}
                className="input-dark"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Burst Acct Threshold</label>
              <input
                type="number"
                min="2"
                max="100"
                value={settings.sharedIp.burstMinDistinctAccounts}
                onChange={(e) =>
                  updateField('sharedIp', 'burstMinDistinctAccounts', e.target.value)
                }
                className="input-dark"
              />
            </div>
          </div>
        </div>

        {/* Core Baseline Rules */}
        <div className="glass-card p-5 space-y-4">
          <div>
            <h4 className="text-sm font-semibold text-white">Core Behavioral Rules</h4>
            <p className="text-xs text-slate-400">Enable/disable and tune existing baseline rules</p>
          </div>
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-white">High Transaction Amount</p>
                <p className="text-slate-400">
                  {settings.highAmount.multiplier}x avg / ${settings.highAmount.minThresholdWithHistory} floor
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={settings.highAmount.points}
                  onChange={(e) => updateField('highAmount', 'points', e.target.value)}
                  className="input-dark w-20 py-1.5"
                  aria-label="High amount points"
                />
                <input
                  type="checkbox"
                  checked={settings.highAmount.enabled}
                  onChange={(e) => updateField('highAmount', 'enabled', e.target.checked)}
                  aria-label="Enable high amount rule"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-white">Multiple Rapid Transactions</p>
                <p className="text-slate-400">
                  {settings.rapidTransactions.minPriorCountInWindow}+ txs in{' '}
                  {settings.rapidTransactions.windowMinutes} min
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={settings.rapidTransactions.points}
                  onChange={(e) => updateField('rapidTransactions', 'points', e.target.value)}
                  className="input-dark w-20 py-1.5"
                  aria-label="Rapid transactions points"
                />
                <input
                  type="checkbox"
                  checked={settings.rapidTransactions.enabled}
                  onChange={(e) => updateField('rapidTransactions', 'enabled', e.target.checked)}
                  aria-label="Enable rapid transactions rule"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-3">
              <span className="font-semibold text-white">New Device Detected</span>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={settings.newDevice.points}
                  onChange={(e) => updateField('newDevice', 'points', e.target.value)}
                  className="input-dark w-20 py-1.5"
                  aria-label="New device points"
                />
                <input
                  type="checkbox"
                  checked={settings.newDevice.enabled}
                  onChange={(e) => updateField('newDevice', 'enabled', e.target.checked)}
                  aria-label="Enable new device rule"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-3">
              <span className="font-semibold text-white">New Location Detected</span>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={settings.newLocation.points}
                  onChange={(e) => updateField('newLocation', 'points', e.target.value)}
                  className="input-dark w-20 py-1.5"
                  aria-label="New location points"
                />
                <input
                  type="checkbox"
                  checked={settings.newLocation.enabled}
                  onChange={(e) => updateField('newLocation', 'enabled', e.target.checked)}
                  aria-label="Enable new location rule"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070d1d] border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-white">Unusual Transaction Time</p>
                <p className="text-slate-400">
                  {String(settings.unusualTime.startHour).padStart(2, '0')}:00–
                  {String(settings.unusualTime.endHour).padStart(2, '0')}:00 UTC
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={settings.unusualTime.points}
                  onChange={(e) => updateField('unusualTime', 'points', e.target.value)}
                  className="input-dark w-20 py-1.5"
                  aria-label="Unusual time points"
                />
                <input
                  type="checkbox"
                  checked={settings.unusualTime.enabled}
                  onChange={(e) => updateField('unusualTime', 'enabled', e.target.checked)}
                  aria-label="Enable unusual time rule"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
