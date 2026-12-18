import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  RotateCcw,
  Eye,
  Edit3,
  RefreshCw,
  SearchCheck,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Download,
} from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import RiskBadge from '../components/common/RiskBadge';
import StatusBadge from '../components/common/StatusBadge';
import TransactionFormModal from '../components/transactions/TransactionFormModal';
import TransactionDetailModal from '../components/transactions/TransactionDetailModal';
import { formatCurrency, formatDateTime } from '../utils/formatters';

export default function TransactionsPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();

  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');

  const [filters, setFilters] = useState({
    search: '',
    riskLevel: '',
    status: '',
    startDate: '',
    endDate: '',
    sortBy: 'timestamp',
    sortOrder: 'desc',
    page: 1,
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editingTx, setEditingTx] = useState(null);
  const [viewingTx, setViewingTx] = useState(null);
  const [rescoringId, setRescoringId] = useState(null);

  const fetchTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page: filters.page,
        limit: 10,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      };
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.riskLevel) params.riskLevel = filters.riskLevel;
      if (filters.status) params.status = filters.status;
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;

      const res = await axiosClient.get('/transactions', { params });
      setTransactions(res.data.data || []);
      setPagination(res.data.pagination || { page: 1, limit: 10, total: 0, totalPages: 1 });
    } catch (err) {
      setBanner(err.response?.data?.message || 'Error loading transactions.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  const handleFilterChange = (name, value) => {
    setFilters((prev) => ({ ...prev, [name]: value, page: 1 }));
  };

  const resetFilters = () => {
    setFilters({
      search: '',
      riskLevel: '',
      status: '',
      startDate: '',
      endDate: '',
      sortBy: 'timestamp',
      sortOrder: 'desc',
      page: 1,
    });
  };

  const handleRescore = async (txId) => {
    setRescoringId(txId);
    try {
      const res = await axiosClient.post(`/transactions/${txId}/analyze`);
      setBanner(res.data.message);
      window.dispatchEvent(new Event('fraudshield:refresh-notifications'));
      fetchTransactions();
    } catch (err) {
      setBanner(err.response?.data?.message || 'Failed to re-evaluate transaction.');
    } finally {
      setRescoringId(null);
    }
  };

  const handleExportCsv = async () => {
    try {
      const params = {};
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.riskLevel) params.riskLevel = filters.riskLevel;
      if (filters.status) params.status = filters.status;
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;

      const res = await axiosClient.get('/transactions/export/csv', {
        params,
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'FraudShield_Transactions.csv');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setBanner('Transactions exported to CSV.');
    } catch (err) {
      setBanner(err.response?.data?.message || 'Failed to export CSV.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white">Transaction Registry</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Monitor, search, filter, and score financial transactions with explainable rules.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={handleExportCsv} className="btn-secondary">
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingTx(null);
              setFormOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Add Transaction
          </button>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-violet-500/10 border border-violet-500/30 text-xs text-violet-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0" />
            <span>{banner}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner('')}
            className="text-slate-400 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filters Card */}
      <div className="glass-card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          <div className="relative xl:col-span-2">
            <Search className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => handleFilterChange('search', e.target.value)}
              placeholder="Search ID, customer, location, device..."
              className="input-dark pl-10"
            />
          </div>

          <select
            value={filters.riskLevel}
            onChange={(e) => handleFilterChange('riskLevel', e.target.value)}
            className="input-dark"
            aria-label="Filter by risk level"
          >
            <option value="">All Risk Levels</option>
            <option value="Low">Low Risk (0–29)</option>
            <option value="Medium">Medium Risk (30–59)</option>
            <option value="High">High Risk (60–100)</option>
          </select>

          <select
            value={filters.status}
            onChange={(e) => handleFilterChange('status', e.target.value)}
            className="input-dark"
            aria-label="Filter by status"
          >
            <option value="">All Statuses</option>
            <option value="Approved">Approved</option>
            <option value="Under Review">Under Review</option>
            <option value="Flagged">Flagged</option>
            <option value="Confirmed Fraud">Confirmed Fraud</option>
            <option value="Cleared">Cleared</option>
            <option value="Blocked">Blocked</option>
          </select>

          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => handleFilterChange('startDate', e.target.value)}
            className="input-dark"
            aria-label="Start date"
          />

          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => handleFilterChange('endDate', e.target.value)}
            className="input-dark"
            aria-label="End date"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Sort by:</span>
            <select
              value={filters.sortBy}
              onChange={(e) => handleFilterChange('sortBy', e.target.value)}
              className="rounded-lg bg-[#070d1d] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="timestamp">Date & Time</option>
              <option value="amount">Amount</option>
              <option value="riskScore">Risk Score</option>
            </select>
            <select
              value={filters.sortOrder}
              onChange={(e) => handleFilterChange('sortOrder', e.target.value)}
              className="rounded-lg bg-[#070d1d] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>

          <button type="button" onClick={resetFilters} className="btn-secondary text-xs py-1.5 px-3">
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </button>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="glass-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-[#091023] text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Transaction ID</th>
                <th className="py-3.5 px-4">Customer</th>
                <th className="py-3.5 px-4">Amount & Type</th>
                <th className="py-3.5 px-4">Location / Device</th>
                <th className="py-3.5 px-4">Date & Time</th>
                <th className="py-3.5 px-4">Risk Score</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Loading transaction records...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No transactions matched your search or filter criteria.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx._id} className="hover:bg-slate-800/35 transition">
                    <td className="py-3.5 px-4 font-mono font-semibold text-white">
                      {tx.transactionId}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-300">{tx.customerId}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-white">{formatCurrency(tx.amount)}</div>
                      <div className="text-[11px] text-slate-400">{tx.transactionType}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-200">{tx.location}</div>
                      <div className="font-mono text-[11px] text-slate-400">{tx.deviceId}</div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-300 whitespace-nowrap">
                      {formatDateTime(tx.timestamp)}
                    </td>
                    <td className="py-3.5 px-4">
                      <RiskBadge level={tx.riskLevel} score={tx.riskScore} />
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={tx.status} />
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingTx(tx)}
                          title="View Details"
                          className="p-1.5 rounded-lg bg-slate-800/70 hover:bg-slate-700 text-slate-300 hover:text-white transition"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/investigations/${tx._id}`)}
                          title="Investigate"
                          className="p-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/30 text-violet-300 transition"
                        >
                          <SearchCheck className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRescore(tx._id)}
                          disabled={rescoringId === tx._id}
                          title="Re-evaluate Risk Score"
                          className="p-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/30 text-blue-300 transition disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${rescoringId === tx._id ? 'animate-spin' : ''}`}
                          />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTx(tx);
                              setFormOpen(true);
                            }}
                            title="Edit Transaction (Admin)"
                            className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 transition"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-800 bg-[#091023] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <span>
            Showing page <strong className="text-white">{pagination.page}</strong> of{' '}
            <strong className="text-white">{pagination.totalPages}</strong> ({pagination.total}{' '}
            total records)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <TransactionFormModal
        isOpen={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingTx(null);
        }}
        editingTransaction={editingTx}
        onSuccess={(resData) => {
          setBanner(resData.message || 'Transaction saved.');
          fetchTransactions();
        }}
      />

      <TransactionDetailModal transaction={viewingTx} onClose={() => setViewingTx(null)} />
    </div>
  );
}
