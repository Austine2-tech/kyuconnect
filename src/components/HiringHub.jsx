import Linkify from './Linkify';
import { useCallback, useEffect, useState } from 'react';
import { BriefcaseBusiness, MessageCircle, Plus, Trash2, UserRound, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import Toast from './Toast';
import PayBox from './PayBox';
import { useFees } from '../lib/fees';
import Loading from './Loading';
import LoadError from './LoadError';
import { CARD, INPUT, PRIMARY, SECONDARY, fee, money } from '../lib/ui';

const PERIODS = ['per shift', 'per day', 'per week', 'per month', 'for the job'];
const EMPTY = { role: '', organization: '', amount: '', period: PERIODS[0], description: '' };

export default function HiringHub({ onMessageMember }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const fees = useFees();
  const [jobs, setJobs] = useState([]);
  const [employers, setEmployers] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadJobs = useCallback(async () => {
    const { data, error } = await supabase
      .from('hiring_jobs')
      .select('id, created_by, role_title, organization, pay_rate, pay_amount_kes, listing_fee_pct, description, status, is_approved, created_at')
      .eq('status', 'open')
      .order('created_at', { ascending: false });
    if (error) {
      setLoadError(error.message || 'Could not load job openings.');
    } else {
      setLoadError('');
      const ids = [...new Set((data || []).map((job) => job.created_by))];
      if (ids.length) {
        const { data: people } = await supabase.from('profiles').select('id, full_name, user_code').in('id', ids);
        setEmployers(Object.fromEntries((people || []).map((person) => [person.id, person])));
      }
      setJobs(data || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadJobs);
  }, [loadJobs]);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const amount = Math.floor(Number(form.amount) || 0);

  async function createJob(event) {
    event.preventDefault();
    if (!user || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    const { error } = await supabase.from('hiring_jobs').insert({
      created_by: user.id,
      role_title: form.role.trim(),
      organization: form.organization.trim(),
      pay_amount_kes: amount,
      pay_rate: `${money(amount)} ${form.period}`,
      description: form.description.trim(),
    });
    setSubmitting(false);
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not save this opening.' });
      return;
    }
    setForm(EMPTY);
    setShowForm(false);
    setFeedback({ type: 'success', text: 'Saved. Pay the posting fee below and your job is posted automatically.' });
    await loadJobs();
  }

  function messageEmployer(job) {
    const code = employers[job.created_by]?.user_code;
    if (!code) {
      setFeedback({ type: 'error', text: 'This employer cannot be contacted right now.' });
      return;
    }
    onMessageMember?.(code, `Hi, I'm interested in the "${job.role_title}" opening on KYU CONNECT Hiring. Could you share more details?`);
  }

  async function removeJob(job) {
    if (!window.confirm(`Remove the "${job.role_title}" opening?`)) return;
    const { error } = await supabase.from('hiring_jobs').delete().eq('id', job.id);
    if (error) setFeedback({ type: 'error', text: error.message || 'Could not remove this opening.' });
    await loadJobs();
  }

  return (
    <section className="mx-auto max-w-4xl space-y-4 text-sm">
      <header className={`${CARD} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-white">
            <BriefcaseBusiness className="h-5 w-5 text-cyan-300" />
            <h1 className="text-lg font-bold">Campus Hiring</h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">Message employers directly. Posting a job costs {fees.job_pct}% of the pay.</p>
        </div>
        <button type="button" onClick={() => setShowForm((open) => !open)} className={PRIMARY}>
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showForm ? 'Close' : 'Post a job'}
        </button>
      </header>

      <Toast message={feedback?.text} type={feedback?.type} onClose={() => setFeedback(null)} />
      <LoadError message={loadError} onRetry={loadJobs} />

      {showForm && (
        <form onSubmit={createJob} className={`${CARD} space-y-3 p-4`}>
          <h2 className="text-sm font-semibold text-white">New job opening</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-300">
              Role / title
              <input required minLength={2} maxLength={120} value={form.role} onChange={set('role')} className={`${INPUT} mt-1`} />
            </label>
            <label className="block text-xs text-slate-300">
              Business or organisation
              <input required minLength={2} maxLength={120} value={form.organization} onChange={set('organization')} className={`${INPUT} mt-1`} />
            </label>
            <label className="block text-xs text-slate-300">
              Pay (KES)
              <input required type="number" inputMode="numeric" min="1" step="1" value={form.amount} onChange={set('amount')} className={`${INPUT} mt-1`} />
            </label>
            <label className="block text-xs text-slate-300">
              Paid
              <select value={form.period} onChange={set('period')} className={`${INPUT} mt-1`}>
                {PERIODS.map((period) => <option key={period}>{period}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-xs text-slate-300">
            Description
            <textarea required minLength={10} maxLength={3000} rows={4} value={form.description} onChange={set('description')} className={`${INPUT} mt-1 resize-y`} />
          </label>
          <p className="text-xs text-amber-200">
            Your name shows on the post. Fee to post ({fees.job_pct}% of pay): <strong>{money(amount ? fee(amount, fees.job_pct / 100) : 0)}</strong>
          </p>
          <button type="submit" disabled={submitting} className={PRIMARY}>
            {submitting ? 'Saving...' : 'Save and pay fee'}
          </button>
        </form>
      )}

      {loading ? (
        <Loading label="Loading job openings" />
      ) : jobs.length === 0 ? (
        <p className={`${CARD} p-6 text-center text-xs text-slate-400`}>No open roles yet.</p>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => {
            const own = job.created_by === user?.id;
            const employer = employers[job.created_by];
            return (
              <article key={job.id} className={`${CARD} space-y-3 p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words font-semibold text-white">{job.role_title}</h2>
                    <p className="mt-1 text-xs text-cyan-200">{job.organization}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                      <UserRound className="h-3.5 w-3.5 text-slate-500" />
                      {employer?.full_name || employer?.user_code || 'Employer'}
                    </p>
                  </div>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1 text-[11px] text-emerald-200">
                    {job.pay_rate}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300"><Linkify text={job.description} /></p>

                {own && !job.is_approved && (job.pay_amount_kes ? (
                  <>
                    <p className="text-[11px] text-amber-200">Only you can see this until the fee is paid.</p>
                    <PayBox purpose="job_posting" entityId={job.id} amount={fee(job.pay_amount_kes, (job.listing_fee_pct || 10) / 100)} onPaid={loadJobs} />
                  </>
                ) : (
                  <p className="text-[11px] text-amber-200">This older post has no pay amount. Remove it and post it again.</p>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
                  <span className="text-[10px] text-slate-500">Posted {new Date(job.created_at).toLocaleDateString()}</span>
                  <div className="flex gap-2">
                    {!own && job.is_approved && onMessageMember && (
                      <button type="button" onClick={() => messageEmployer(job)} className={SECONDARY}>
                        <MessageCircle className="h-4 w-4" /> Message employer
                      </button>
                    )}
                    {(own || isAdmin) && (
                      <button type="button" onClick={() => removeJob(job)} aria-label="Remove opening" className="rounded-lg p-2 text-slate-400 hover:text-rose-300">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
