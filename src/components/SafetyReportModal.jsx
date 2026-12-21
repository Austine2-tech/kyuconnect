import { useState } from 'react';
import { ShieldAlert, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';

const REPORT_REASONS = [
  'Suspicious or impersonating account',
  'Harassment or disrespectful messages',
  'Age or Kirinyaga University eligibility concern',
  'Spam or unverified payment/solicitation',
  'Other campus safety concern',
];

export default function SafetyReportModal({ targetMember, onClose }) {
  const { user } = useAuth();
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!targetMember) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!supabase || !user) return;

    setSubmitting(true);
    setFeedback(null);

    try {
      const validation = await validateUserText(supabase, 'safety_report', details.trim());
      if (!validation.allowed) {
        setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
        return;
      }

      let error;
      if (targetMember.umalaya_id) {
        // Umalaya members are anonymous: report by their Umalaya ID, never by real identity.
        ({ error } = await supabase.rpc('report_umalaya_member', {
          p_umalaya_id: targetMember.umalaya_id,
          p_reason: reason,
          p_details: details.trim() || null,
        }));
      } else {
        ({ error } = await supabase.from('safety_reports').insert({
          reporter_id: user.id,
          reported_user_id: targetMember.id,
          reason,
          details: details.trim() || null,
          ...(targetMember.post_id ? { post_id: targetMember.post_id } : {}),
        }));
      }
      if (error) throw error;

      setFeedback({
        type: 'success',
        text: 'Safety report submitted to KYU CONNECT moderation. Thank you for helping keep campus safe.',
      });
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not submit this report.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-[#0d1126] p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-rose-950/80 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">{targetMember.post_id ? 'Report this post' : 'Report Campus Member'}</h3>
              <p className="text-xs font-mono text-slate-400">{targetMember.umalaya_id || targetMember.display_name || targetMember.user_code || 'KyU member'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Reason for Report</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white focus:border-rose-500 focus:outline-none"
            >
              {REPORT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Additional Context (Optional)</label>
            <textarea
              rows={3}
              maxLength={400}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Share specific details so an admin can review fairly..."
              className="w-full rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-rose-500 focus:outline-none resize-none"
            />
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-[#070a18] px-4 py-2 text-xs text-slate-300 hover:text-white transition cursor-pointer"
            >
              Close
            </button>
            {!feedback?.type && (
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 transition cursor-pointer"
              >
                {submitting ? 'Submitting...' : 'Submit Safety Report'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}