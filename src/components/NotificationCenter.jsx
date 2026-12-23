import Linkify from './Linkify';
import { useCallback, useEffect, useState } from 'react';
import { Bell, Send, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

export default function NotificationCenter() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [announcements, setAnnouncements] = useState([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [alertPermission, setAlertPermission] = useState(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );

  async function enableAlerts() {
    try {
      setAlertPermission(await Notification.requestPermission());
    } catch {
      setAlertPermission('denied');
    }
  }

  const loadAnnouncements = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      setFeedback({ type: 'error', text: 'Notifications are unavailable because Supabase is not configured.' });
      return;
    }
    const { data, error } = await supabase
      .from('campus_announcements')
      .select('id, title, message, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      setAnnouncements([]);
      setFeedback({ type: 'error', text: error.message || 'Could not load campus updates.' });
    } else {
      setAnnouncements(data || []); try { if (data?.[0]?.created_at) localStorage.setItem('kyu_updates_seen', data[0].created_at); } catch { /* badge storage unavailable */ }
      setFeedback(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadAnnouncements);
  }, [loadAnnouncements]);

  async function deleteAnnouncement(id) {
    if (!window.confirm('Delete this update for everyone?')) return;
    const { error } = await supabase.from('campus_announcements').delete().eq('id', id);
    if (error) setFeedback({ type: 'error', text: error.message });
    else await loadAnnouncements();
  }

  async function publishAnnouncement(event) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    if (!supabase || !user || !isAdmin || publishing) return;
    if (cleanTitle.length < 2 || cleanTitle.length > 120 || cleanMessage.length < 2 || cleanMessage.length > 3000) {
      setFeedback({ type: 'error', text: 'Enter a title (2-120 characters) and update (2-3,000 characters).' });
      return;
    }

    setPublishing(true);
    setFeedback(null);
    try {
      const { error } = await supabase.from('campus_announcements').insert({
        author_id: user.id,
        title: cleanTitle,
        message: cleanMessage,
      });
      if (error) throw error;
      setTitle('');
      setMessage('');
      setFeedback({ type: 'success', text: 'Update published to all members.' });
      await loadAnnouncements(); setFeedback({ type: 'success', text: 'Update published to all members.' });
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not publish this update.' });
    } finally {
      setPublishing(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 text-sm">
      <header className="rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div className="flex items-center gap-2 text-white">
          <Bell className="h-5 w-5 text-amber-300" />
          <h1 className="text-lg font-bold">Notification Center</h1>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Campus-wide updates published by administrators.
        </p>
        {alertPermission === 'default' && (
          <button
            type="button"
            onClick={enableAlerts}
            className="mt-3 inline-flex items-center gap-2 rounded-lg border border-amber-400/60 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-950/30"
          >
            <Bell className="h-3.5 w-3.5" /> Turn on alerts for new updates
          </button>
        )}
        {alertPermission === 'granted' && (
          <p className="mt-3 text-[11px] text-emerald-300">Alerts are on while KYU CONNECT is open.</p>
        )}
      </header>

      {feedback && (
        <p
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border p-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          {feedback.text}
        </p>
      )}

      {isAdmin && (
        <form onSubmit={publishAnnouncement} className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-sky-300" /> Share an update with all members
          </h2>
          <label className="block text-xs text-slate-300">
            Title
            <input
              required
              minLength={2}
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Update
            <textarea
              required
              minLength={2}
              maxLength={3000}
              rows={4}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <button
            type="submit"
            disabled={publishing || !title.trim() || !message.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {publishing ? 'Publishing...' : 'Publish to Members'}
          </button>
        </form>
      )}

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Latest updates</h2>
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-400">Loading notifications...</p>
        ) : announcements.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-[#070a18] p-6 text-center text-xs text-slate-400">
            No campus updates have been published yet.
          </p>
        ) : (
          announcements.map((announcement) => (
            <article key={announcement.id} className="space-y-2 rounded-xl border border-slate-800 bg-[#070a18] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-semibold text-white">{announcement.title}</h3>
                <time className="text-[10px] text-slate-500" dateTime={announcement.created_at}>
                  {new Date(announcement.created_at).toLocaleString()}
                </time>
              </div>
              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">
                <Linkify text={announcement.message} />
              </p>
              {isAdmin && (
                <button type="button" onClick={() => deleteAnnouncement(announcement.id)} className="min-h-9 rounded-lg border border-rose-500/40 px-3 text-xs font-semibold text-rose-200">
                  Delete
                </button>
              )}
            </article>
          ))
        )}
      </section>
    </section>
  );
}
