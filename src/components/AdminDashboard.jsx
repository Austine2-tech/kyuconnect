import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, RefreshCw, Save, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import AdminWorkQueue from './AdminWorkQueue';

const STATUS_OPTIONS = ['completed', 'pending', 'reviewed', 'reverted'];

export function AdminDashboard({ currentUser, profile, onBackToFeed, section = '' }) {
  // With a section, only that part is shown (used by the admin console).
  const show = (name) => !section || section === name;
  const [logs, setLogs] = useState([]);
  const [privateProfiles, setPrivateProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [actionType, setActionType] = useState('moderation');
  const [targetType, setTargetType] = useState('post');
  const [targetId, setTargetId] = useState('');
  const [status, setStatus] = useState('completed');
  const [notes, setNotes] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({
    action_type: '',
    target_type: '',
    target_id: '',
    status: 'completed',
    notes: '',
  });

  const isAdmin = profile?.role === 'admin';

  async function setSuspended(member) {
    const suspend = !member.is_suspended;
    const question = suspend
      ? `Suspend ${member.full_name || member.user_code}? They are signed out and cannot sign in until you restore them.`
      : `Restore ${member.full_name || member.user_code}?`;
    if (!window.confirm(question)) return;
    setError('');
    setNotice('');
    const { error: suspendError } = await supabase.rpc('admin_set_suspended', { p_user_code: member.user_code, p_suspended: suspend });
    if (suspendError) setError(suspendError.message);
    else {
      setNotice(suspend ? 'Member suspended.' : 'Member restored.');
      await loadLogs();
    }
  }

  const loadLogs = useCallback(async () => {
    if (!supabase || !currentUser || !isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');

    const [logsResult, profilesResult] = await Promise.all([
      supabase
        .from('admin_activity_logs')
        .select(`
          id,
          actor_admin_id,
          action_type,
          target_type,
          target_id,
          status,
          notes,
          created_at,
          updated_at,
          actor:profiles!admin_activity_logs_actor_admin_id_fkey (id, user_code)
        `)
        .order('created_at', { ascending: false }),
      supabase.rpc('admin_list_private_profiles'),
    ]);

    if (logsResult.error || profilesResult.error) {
      const fetchError = logsResult.error || profilesResult.error;
      setError(fetchError.message || 'Failed to load admin data.');
    } else {
      setLogs(logsResult.data || []);
      setPrivateProfiles(profilesResult.data || []);
    }
    setLoading(false);
  }, [currentUser, isAdmin]);

  useEffect(() => {
    Promise.resolve().then(loadLogs);
  }, [loadLogs]);

  const handleCreateLog = async (e) => {
    e.preventDefault();
    if (!supabase || !currentUser || !isAdmin) return;
    if (!actionType.trim()) {
      setError('Action type is required.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');

    const { error: insertError } = await supabase
      .from('admin_activity_logs')
      .insert({
        actor_admin_id: currentUser.id,
        action_type: actionType.trim(),
        target_type: targetType.trim() || 'general',
        target_id: targetId.trim(),
        status,
        notes: notes.trim(),
      });

    setSaving(false);

    if (insertError) {
      setError(insertError.message || 'Could not save activity log.');
      return;
    }

    setTargetId('');
    setNotes('');
    setNotice('Admin activity logged.');
    await loadLogs();
  };

  const startEditing = (item) => {
    setEditingId(item.id);
    setError('');
    setNotice('');
    setEditDraft({
      action_type: item.action_type || '',
      target_type: item.target_type || 'general',
      target_id: item.target_id || '',
      status: item.status || 'completed',
      notes: item.notes || '',
    });
  };

  const cancelEditing = () => {
    setEditingId(null);
  };

  const handleSaveEdit = async (logId) => {
    if (!supabase || !isAdmin) return;
    if (!editDraft.action_type.trim()) {
      setError('Action type cannot be empty.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');

    const { error: updateError } = await supabase
      .from('admin_activity_logs')
      .update({
        action_type: editDraft.action_type.trim(),
        target_type: editDraft.target_type.trim() || 'general',
        target_id: editDraft.target_id.trim(),
        status: editDraft.status,
        notes: editDraft.notes.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', logId);

    setSaving(false);

    if (updateError) {
      setError(updateError.message || 'Failed to update activity log.');
      return;
    }

    setEditingId(null);
    setNotice('Activity log updated.');
    await loadLogs();
  };

  if (!currentUser) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#070a18] p-6 text-slate-200 space-y-3">
        <h2 className="text-lg font-semibold text-white">Admin Sign-In Required</h2>
        <p className="text-xs text-slate-400">
          Sign in with an admin phone account to access{' '}
          <span className="font-mono text-slate-200">/admin</span>.
        </p>
        <button
          type="button"
          onClick={onBackToFeed}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
        >
          Back to Campus Feed
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-[#070a18] p-6 text-slate-200 space-y-3">
        <h2 className="text-lg font-semibold text-rose-300">Access Restricted (/admin)</h2>
        <p className="text-xs text-slate-400">
          Your phone account does not have{' '}
          <span className="font-mono text-slate-200">role = &apos;admin&apos;</span>.
        </p>
        <button
          type="button"
          onClick={onBackToFeed}
          className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          Return to Feed
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-slate-200">
      {!section && (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">KYU CONNECT Admin Dashboard</h1>
            <p className="text-xs text-slate-400">
              Route: <span className="font-mono text-slate-300">/admin</span> · Pending work, members and activity logs
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onBackToFeed}
            className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Feed View
          </button>
        </div>
      </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {show('work') && <AdminWorkQueue />}

      {show('members') && (
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div>
          <h2 className="text-sm font-semibold text-white">Private Member Information</h2>
          <p className="mt-1 text-xs text-slate-400">
            Admin-only account details. Direct messages are not included or readable by admins.
          </p>
        </div>
        <div className="max-h-80 overflow-auto">
          <table className="w-full min-w-[42rem] text-left text-xs">
            <thead className="sticky top-0 bg-[#0d1126] text-slate-400">
              <tr>
                <th className="px-3 py-2">Anonymous ID</th>
                <th className="px-3 py-2">Name / Email</th>
                <th className="px-3 py-2">Registration / Phone</th>
                <th className="px-3 py-2">Course</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Access</th>
              </tr>
            </thead>
            <tbody>
              {privateProfiles.map((member) => (
                <tr key={member.user_code} className="border-t border-slate-800 text-slate-300">
                  <td className="px-3 py-2 font-mono text-purple-200">{member.user_code}</td>
                  <td className="px-3 py-2">
                    <span className="block text-white">{member.full_name || '—'}</span>
                    <span className="text-slate-400">{member.kyu_email || '—'}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="block">{member.registration_number || '—'}</span>
                    <span className="text-slate-400">{member.whatsapp_phone || '—'}</span>
                  </td>
                  <td className="px-3 py-2">{member.course || '—'}</td>
                  <td className="px-3 py-2">{member.role}</td>
                  <td className="px-3 py-2">
                    {member.role !== 'admin' && (
                      <button type="button" onClick={() => setSuspended(member)} className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${member.is_suspended ? 'border-emerald-500/40 text-emerald-200' : 'border-rose-500/40 text-rose-200'}`}>
                        {member.is_suspended ? 'Restore' : 'Suspend'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {privateProfiles.length === 0 && !loading && (
                <tr>
                  <td colSpan="6" className="px-3 py-4 text-center text-slate-500">
                    No member profiles found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {show('log') && (
      <>
      <form
        onSubmit={handleCreateLog}
        className="rounded-2xl border border-slate-800 bg-[#070a18] p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Plus className="h-4 w-4 text-indigo-400" />
          Log Admin Activity
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Action Type</label>
            <input
              type="text"
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              placeholder="e.g. post_removed, user_warned"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Target Type</label>
            <input
              type="text"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
              placeholder="e.g. post, user, report"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Target ID / Reference</label>
            <input
              type="text"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="Optional ID or handle"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Notes / Context</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Describe what happened or why this action was taken..."
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : 'Save Activity Entry'}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-800 bg-[#070a18] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            Admin Activity Logs ({logs.length})
          </h2>
          <span className="text-[11px] text-slate-400">
            Admins can edit any admin&apos;s activity entry
          </span>
        </div>

        {loading ? (
          <p className="text-xs text-slate-400">Loading activity logs...</p>
        ) : logs.length === 0 ? (
          <p className="text-xs text-slate-400">No admin activity logs recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {logs.map((item) => {
              const isEditing = editingId === item.id;
              const actorName = item.actor?.user_code || item.actor_admin_id;

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Action Type</label>
                          <input
                            type="text"
                            value={editDraft.action_type}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, action_type: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Target Type</label>
                          <input
                            type="text"
                            value={editDraft.target_type}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, target_type: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Target ID</label>
                          <input
                            type="text"
                            value={editDraft.target_id}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, target_id: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Status</label>
                          <select
                            value={editDraft.status}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, status: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Notes</label>
                        <input
                          type="text"
                          value={editDraft.notes}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, notes: e.target.value }))
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleSaveEdit(item.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {saving ? 'Saving...' : 'Save Changes'}
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-300">
                            {item.action_type}
                          </span>
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                            {item.status}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            by <strong className="text-slate-200">{actorName}</strong>
                          </span>
                        </div>
                        <p className="text-xs text-slate-200">
                          {item.notes || <span className="italic text-slate-500">No notes</span>}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Target: {item.target_type}
                          {item.target_id ? ` (${item.target_id})` : ''} · Updated{' '}
                          {new Date(item.updated_at || item.created_at).toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => startEditing(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}
