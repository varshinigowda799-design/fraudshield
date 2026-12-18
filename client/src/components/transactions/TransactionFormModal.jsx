import { useState, useEffect } from 'react';
import { AlertTriangle, PlusCircle, Save } from 'lucide-react';
import Modal from '../common/Modal';
import axiosClient from '../../api/axiosClient';

const TYPES = ['Transfer', 'Payment', 'Withdrawal', 'Purchase', 'Deposit'];
const STATUSES = ['Approved', 'Under Review', 'Flagged', 'Confirmed Fraud', 'Cleared', 'Blocked'];

export default function TransactionFormModal({
  isOpen,
  onClose,
  onSuccess,
  editingTransaction = null,
}) {
  const isEditing = Boolean(editingTransaction);

  const [form, setForm] = useState({
    customerId: '',
    amount: '',
    transactionType: 'Transfer',
    location: '',
    latitude: '',
    longitude: '',
    deviceId: '',
    ipAddress: '',
    timestamp: '',
    status: 'Approved',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (editingTransaction) {
      setForm({
        customerId: editingTransaction.customerId || '',
        amount: editingTransaction.amount ?? '',
        transactionType: editingTransaction.transactionType || 'Transfer',
        location: editingTransaction.location || '',
        latitude:
          editingTransaction.latitude !== null && editingTransaction.latitude !== undefined
            ? String(editingTransaction.latitude)
            : '',
        longitude:
          editingTransaction.longitude !== null && editingTransaction.longitude !== undefined
            ? String(editingTransaction.longitude)
            : '',
        deviceId: editingTransaction.deviceId || '',
        ipAddress: editingTransaction.ipAddress || '',
        timestamp: editingTransaction.timestamp
          ? new Date(editingTransaction.timestamp).toISOString().slice(0, 16)
          : '',
        status: editingTransaction.status || 'Approved',
        notes: editingTransaction.notes || '',
      });
    } else {
      setForm({
        customerId: 'CUST-1001',
        amount: '',
        transactionType: 'Transfer',
        location: 'New York, US',
        latitude: '40.7128',
        longitude: '-74.0060',
        deviceId: 'DEV-IPHONE-101',
        ipAddress: '',
        timestamp: new Date().toISOString().slice(0, 16),
        status: 'Approved',
        notes: '',
      });
    }
    setError('');
  }, [editingTransaction, isOpen]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const applySuspiciousSample = () => {
    // Targets seeded customer CUST-1001 with anomalous amount, new device, new location, coordinates, and 02:15 UTC hour
    const todayUtc = new Date();
    todayUtc.setUTCHours(2, 15, 0, 0);
    setForm({
      customerId: 'CUST-1001',
      amount: '6800',
      transactionType: 'Transfer',
      location: 'Zurich, CH',
      latitude: '47.3769',
      longitude: '8.5417',
      deviceId: 'DEV-UNKNOWN-X99',
      ipAddress: '198.51.100.142',
      timestamp: todayUtc.toISOString().slice(0, 16),
      status: 'Approved',
      notes: 'Simulated anomalous cross-border wire for rule verification',
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const payload = {
        amount: Number(form.amount),
        transactionType: form.transactionType,
        location: form.location.trim(),
        latitude: form.latitude.trim() === '' ? null : Number(form.latitude),
        longitude: form.longitude.trim() === '' ? null : Number(form.longitude),
        deviceId: form.deviceId.trim(),
        ipAddress: form.ipAddress.trim(),
        notes: form.notes.trim(),
      };

      if (!isEditing) {
        payload.customerId = form.customerId.trim().toUpperCase();
        if (form.timestamp) {
          payload.timestamp = new Date(`${form.timestamp}:00.000Z`).toISOString();
        }
        const res = await axiosClient.post('/transactions', payload);
        window.dispatchEvent(new Event('fraudshield:refresh-notifications'));
        onSuccess(res.data);
      } else {
        payload.status = form.status;
        const res = await axiosClient.put(`/transactions/${editingTransaction._id}`, payload);
        window.dispatchEvent(new Event('fraudshield:refresh-notifications'));
        onSuccess(res.data);
      }
      onClose();
    } catch (err) {
      const apiErrors = err.response?.data?.errors;
      if (Array.isArray(apiErrors) && apiErrors.length > 0) {
        setError(apiErrors.map((item) => item.message).join(' '));
      } else {
        setError(err.response?.data?.message || 'Failed to save transaction.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? `Edit Transaction ${editingTransaction.transactionId}` : 'Record New Transaction'}
      subtitle={
        isEditing
          ? 'Admin update re-evaluates explainable fraud scoring if core fields change.'
          : 'Submitted transactions are scored immediately by the explainable fraud engine.'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {!isEditing && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-violet-500/10 border border-violet-500/25">
            <p className="text-xs text-slate-300">
              Want to test high-risk alert generation against seeded customer <span className="font-mono text-violet-300">CUST-1001</span>?
            </p>
            <button
              type="button"
              onClick={applySuspiciousSample}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 border border-violet-500/40 text-xs font-semibold text-violet-200 transition"
            >
              Fill High-Risk Sample
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Customer ID *</label>
            <input
              type="text"
              name="customerId"
              value={form.customerId}
              onChange={handleChange}
              disabled={isEditing}
              required
              placeholder="e.g. CUST-1001"
              className="input-dark disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Amount (USD) *</label>
            <input
              type="number"
              name="amount"
              step="0.01"
              min="0.01"
              value={form.amount}
              onChange={handleChange}
              required
              placeholder="e.g. 1250.00"
              className="input-dark"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Transaction Type *</label>
            <select
              name="transactionType"
              value={form.transactionType}
              onChange={handleChange}
              className="input-dark"
            >
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Location *</label>
            <input
              type="text"
              name="location"
              value={form.location}
              onChange={handleChange}
              required
              placeholder="e.g. New York, US"
              className="input-dark"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Latitude (Optional)
            </label>
            <input
              type="number"
              name="latitude"
              step="any"
              min="-90"
              max="90"
              value={form.latitude}
              onChange={handleChange}
              placeholder="e.g. 40.7128"
              className="input-dark"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Longitude (Optional)
            </label>
            <input
              type="number"
              name="longitude"
              step="any"
              min="-180"
              max="180"
              value={form.longitude}
              onChange={handleChange}
              placeholder="e.g. -74.0060"
              className="input-dark"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Device ID *</label>
            <input
              type="text"
              name="deviceId"
              value={form.deviceId}
              onChange={handleChange}
              required
              placeholder="e.g. DEV-IPHONE-101"
              className="input-dark"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">IP Address (Optional)</label>
            <input
              type="text"
              name="ipAddress"
              value={form.ipAddress}
              onChange={handleChange}
              placeholder="e.g. 192.0.2.10"
              className="input-dark"
            />
          </div>

          {!isEditing ? (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Transaction Date & Time (UTC)
              </label>
              <input
                type="datetime-local"
                name="timestamp"
                value={form.timestamp}
                onChange={handleChange}
                className="input-dark"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Evaluated in UTC. Activity between 00:00 and 04:59 UTC triggers the Unusual Time (+10) rule.
              </p>
            </div>
          ) : (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Transaction Status</label>
              <select
                name="status"
                value={form.status}
                onChange={handleChange}
                className="input-dark"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Notes (Optional)</label>
            <textarea
              name="notes"
              rows={2}
              value={form.notes}
              onChange={handleChange}
              placeholder="Additional transaction context..."
              className="input-dark"
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary">
            {isEditing ? <Save className="h-4 w-4" /> : <PlusCircle className="h-4 w-4" />}
            {submitting ? 'Analyzing & Saving...' : isEditing ? 'Save Changes' : 'Submit & Score'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
