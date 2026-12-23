import Linkify from './Linkify';
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, MessageSquareHeart, Send } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, detectContactSharing } from '../lib/contactSafety';

export default function ConfessionHub() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [confessions, setConfessions] = useState([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadConfessions = useCallback(async () => {
    if (!supabase) {
      setFeedback({ type: 'error', text: 'Confessions are unavailable because Supabase is not configured.' });
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from('confessions')
      .select('id, message, anonymous_code, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not load confessions.' });
      setConfessions([]);
    } else {
      setConfessions(data || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadConfessions);
  }, [loadConfessions]);

  async function handleDelete(id) {
    if (!window.confirm('Delete this confession for everyone?')) return;
    const { error } = await supabase.from('confessions').delete().eq('id', id);
    if (error) setFeedback({ type: 'error', text: error.message });
    else setConfessions((current) => current.filter((item) => item.id !== id));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!supabase || !user) {
      setFeedback({ type: 'error', text: 'Sign in to post a confession.' });
      return;
    }
    const cleanMessage = message.trim();
    if (!cleanMessage) return;
    if (detectContactSharing(cleanMessage)) {
      setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const { error } = await supabase.from('confessions').insert({
        author_id: user.id,
        message: cleanMessage,
      });
      if (error) throw error;
      setMessage('');
      setFeedback({ type: 'success', text: 'Your confession was shared anonymously.' });
      await loadConfessions();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not submit this confession.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 text-sm">
      <header className="rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div className="flex items-center gap-2 text-white">
          <MessageSquareHeart className="h-5 w-5 text-pink-300" />
          <h1 className="text-lg font-bold">Confessions</h1>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Confessions are shown with a unique anonymous code, never your member ID or profile.
          Please avoid details that could identify you or someone else.
        </p>
      </header>

      {feedback && (
        <p
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
          }`}
        >
          {feedback.type === 'success'
            ? <CheckCircle2 className="h-4 w-4 shrink-0" />
            : <AlertCircle className="h-4 w-4 shrink-0" />}
          {feedback.text}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-4">
        <label className="block text-xs text-slate-300">
          Your confession
          <textarea
            required
            minLength={1}
            maxLength={2000}
            rows={4}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Share what is on your mind. Your post will only show as Anonymous."
            className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500"
          />
        </label>
        <button
          type="submit"
          disabled={submitting || !message.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          {submitting ? 'Posting anonymously...' : 'Post Anonymously'}
        </button>
      </form>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Anonymous confessions
        </h2>
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-400">Loading confessions...</p>
        ) : confessions.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-[#070a18] p-6 text-center text-xs text-slate-400">
            No confessions have been shared yet.
          </p>
        ) : (
          confessions.map((confession) => (
            <article key={confession.id} className="space-y-2 rounded-xl border border-slate-800 bg-[#070a18] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full border border-pink-500/30 bg-pink-950/40 px-2.5 py-1 text-[10px] font-semibold text-pink-200">
                  {confession.anonymous_code || 'Anonymous'}
                </span>
                <time className="text-[10px] text-slate-500" dateTime={confession.created_at}>
                  {new Date(confession.created_at).toLocaleString()}
                </time>
              </div>
              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                <Linkify text={confession.message} />
              </p>
              {isAdmin && (
                <button type="button" onClick={() => handleDelete(confession.id)} className="min-h-9 rounded-lg border border-rose-500/40 px-3 text-xs font-semibold text-rose-200">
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
