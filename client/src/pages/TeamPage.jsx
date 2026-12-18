import { useState, useEffect, useCallback } from 'react';
import { Users, Shield, UserCheck, UserX, RefreshCw } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../utils/formatters';

export default function TeamPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axiosClient.get('/auth/users');
      setUsers(res.data.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load team accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleUpdateUser = async (userId, updates) => {
    setUpdatingId(userId);
    setFeedback('');
    setError('');
    try {
      const res = await axiosClient.patch(`/auth/users/${userId}/role`, updates);
      setFeedback(res.data.message || 'User permissions updated.');
      setUsers((prev) =>
        prev.map((u) => (u._id === userId ? { ...u, ...res.data.data } : u))
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update user permissions.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white flex items-center gap-2">
            <Users className="h-5 w-5 text-violet-400" />
            Team & Role Management
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Manage analyst & administrator access, roles, and account activation status.
          </p>
        </div>

        <button type="button" onClick={fetchUsers} className="btn-secondary text-xs py-2">
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      <div className="glass-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-[#091023] text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Team Member</th>
                <th className="py-3.5 px-4">Department</th>
                <th className="py-3.5 px-4">Role</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Last Login</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Loading team members...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No users found.
                  </td>
                </tr>
              ) : (
                users.map((member) => {
                  const isSelf = member._id === currentUser?.id;
                  const isUpdating = updatingId === member._id;

                  return (
                    <tr key={member._id} className="hover:bg-slate-800/35 transition">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-white flex items-center gap-2">
                          <span>{member.name}</span>
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px] font-semibold">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-slate-400">{member.email}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-300">{member.department || 'Fraud Operations'}</td>
                      <td className="py-3.5 px-4">
                        <select
                          value={member.role}
                          disabled={isSelf || isUpdating}
                          onChange={(e) => handleUpdateUser(member._id, { role: e.target.value })}
                          className="rounded-lg bg-[#070d1d] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 disabled:opacity-50"
                          aria-label={`Role for ${member.name}`}
                        >
                          <option value="analyst">Analyst</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            member.isActive
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              : 'bg-red-500/15 text-red-400 border-red-500/30'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              member.isActive ? 'bg-emerald-400' : 'bg-red-400'
                            }`}
                          />
                          {member.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 whitespace-nowrap">
                        {formatDateTime(member.lastLogin)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isSelf ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <Shield className="h-3.5 w-3.5" />
                            Protected
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() =>
                              handleUpdateUser(member._id, { isActive: !member.isActive })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition disabled:opacity-50 ${
                              member.isActive
                                ? 'bg-red-500/10 hover:bg-red-500/20 text-red-300 border-red-500/30'
                                : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            }`}
                          >
                            {member.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                Activate
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
