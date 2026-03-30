import React, { useState, useEffect } from 'react';
import { ShieldCheck, UserCheck, UserX, AlertCircle } from 'lucide-react';
import { motion } from 'motion/react';

export const AdminDashboard = () => {
  const [pendingUsers, setPendingUsers] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchPendingUsers = async () => {
    try {
      const res = await fetch('/api/admin/pending-users');
      if (res.status === 401) {
        localStorage.removeItem('user');
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch pending users');
      setPendingUsers(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPendingUsers();
  }, []);

  const approveUser = async (userId: number) => {
    try {
      const res = await fetch('/api/admin/approve-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (res.status === 401) {
        localStorage.removeItem('user');
        window.location.href = '/login';
        return;
      }
      if (!res.ok) throw new Error('Failed to approve user');
      fetchPendingUsers();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-blue-500 rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/20">
          <ShieldCheck className="w-6 h-6 text-white" />
        </div>
        <div>
          <h2 className="text-lg font-bold tracking-tight">Admin Dashboard</h2>
          <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">User Approval & Management</p>
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-xl flex items-center gap-3 text-red-400 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-zinc-800 bg-zinc-900/50">
          <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-300">Pending Approvals</h3>
        </div>
        <div className="divide-y divide-zinc-800">
          {loading ? (
            <div className="p-8 text-center text-zinc-500 text-sm font-mono animate-pulse">Loading pending users...</div>
          ) : pendingUsers.length === 0 ? (
            <div className="p-8 text-center text-zinc-500 text-sm font-mono italic">No pending user approvals</div>
          ) : (
            pendingUsers.map((user) => (
              <motion.div 
                key={user.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="p-4 flex items-center justify-between hover:bg-zinc-950/50 transition-colors"
              >
                <div className="flex items-center gap-4">
                  <div className="w-8 h-8 bg-zinc-800 rounded-full flex items-center justify-center text-xs font-bold text-zinc-400">
                    {user.username[0].toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-zinc-100">{user.username}</p>
                    <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">{user.role}</p>
                  </div>
                </div>
                <button 
                  onClick={() => approveUser(user.id)}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold transition-all shadow-lg shadow-emerald-500/10"
                >
                  <UserCheck className="w-3 h-3" />
                  Approve
                </button>
              </motion.div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
