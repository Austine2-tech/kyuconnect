import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, BriefcaseBusiness, CheckCircle2, Clock3, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

function Feedback({ feedback }) {
  if (!feedback) return null;
  return (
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
  );
}

export default function HiringHub({ onMessageMember }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [jobs, setJobs] = useState([]);
  const [clearanceByJob, setClearanceByJob] = useState({});
  const [applications, setApplications] = useState(new Set());
  const [myJobIds, setMyJobIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [roleTitle, setRoleTitle] = useState('');
  const [organization, setOrganization] = useState('');
  const [payRate, setPayRate] = useState('');
  const [description, setDescription] = useState('');
  const [applicationJobId, setApplicationJobId] = useState('');
  const [applicationText, setApplicationText] = useState('');
  const [submittingJob, setSubmittingJob] = useState(false);
  const [busyJobId, setBusyJobId] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [applicants, setApplicants] = useState([]);

  const loadHiringData = useCallback(async () => {
    if (!supabase || !user) {
      setLoading(false);
      setFeedback({ type: 'error', text: 'Sign in to browse campus hiring.' });
      return;
    }

    setLoading(true);
    const [jobsResult, clearanceResult, applicationResult, ownJobsResult] = await Promise.all([
      supabase
        .from('hiring_jobs')
        .select('id, role_title, organization, pay_rate, description, status, is_approved, created_at')
        .eq('status', 'open')
        .order('created_at', { ascending: false }),
      supabase
        .from('hiring_clearance_requests')
        .select('job_id, status')
        .eq('applicant_id', user.id),
      supabase
        .from('hiring_applications')
        .select('job_id')
        .eq('applicant_id', user.id),
      supabase.rpc('get_my_hiring_job_ids'),
    ]);

    const loadError =
      jobsResult.error || clearanceResult.error || applicationResult.error || ownJobsResult.error;
    if (loadError) {
      setFeedback({
        type: 'error',
        text: loadError.message || 'Could not load hiring data. Apply the campus module migration if needed.',
      });
      setJobs([]);
      setClearanceByJob({});
      setApplications(new Set());
      setMyJobIds(new Set());
    } else {
      setJobs(jobsResult.data || []);
      setClearanceByJob(Object.fromEntries(
        (clearanceResult.data || []).map((request) => [request.job_id, request.status])
      ));
      setApplications(new Set((applicationResult.data || []).map((application) => application.job_id)));
      const ownIds = ownJobsResult.data || [];
      setMyJobIds(new Set(ownIds));
      setFeedback(null);
      if (ownIds.length > 0) {
        const { data: apps } = await supabase
          .from('hiring_applications')
          .select('job_id, applicant_id, application_text')
          .in('job_id', ownIds);
        const ids = [...new Set((apps || []).map((a) => a.applicant_id))];
        let people = {};
        if (ids.length > 0) {
          const { data: profs } = await supabase.from('profiles').select('id, user_code, full_name').in('id', ids);
          people = Object.fromEntries((profs || []).map((p) => [p.id, p]));
        }
        setApplicants((apps || []).map((a) => ({ ...a, person: people[a.applicant_id] })));
      } else {
        setApplicants([]);
      }
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    Promise.resolve().then(loadHiringData);
  }, [loadHiringData]);

  async function handleCreateJob(event) {
    event.preventDefault();
    if (!supabase || !user || submittingJob) return;
    const clean = {
      role_title: roleTitle.trim(),
      organization: organization.trim(),
      pay_rate: payRate.trim(),
      description: description.trim(),
    };

    setSubmittingJob(true);
    setFeedback(null);
    try {
      const { error } = await supabase.from('hiring_jobs').insert({
        created_by: user.id,
        ...clean,
      });
      if (error) throw error;

      setRoleTitle('');
      setOrganization('');
      setPayRate('');
      setDescription('');
      setShowForm(false);
      setFeedback({ type: 'success', text: 'Job opening posted.' });
      await loadHiringData();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not post this opening.' });
    } finally {
      setSubmittingJob(false);
    }
  }

  async function messageEmployer(job) {
    const { data, error } = await supabase.rpc('get_hiring_employer_code', { p_job_id: job.id });
    if (error || !data) {
      setFeedback({ type: 'error', text: error?.message || 'Could not open the employer chat.' });
      return;
    }
    onMessageMember?.(
      data,
      `Hi, I'm interested in the "${job.role_title}" opening on KYU CONNECT Hiring. Could you share more details?`,
    );
  }

  async function requestClearance(jobId) {
    if (!supabase || busyJobId) return;
    setBusyJobId(jobId);
    setFeedback(null);
    try {
      const { error } = await supabase.rpc('request_hiring_clearance', {
        p_job_id: jobId,
      });
      if (error) throw error;
      setFeedback({ type: 'success', text: 'Request sent. Wait for Admin approval before applying.' });
      await loadHiringData();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not request Admin clearance.' });
    } finally {
      setBusyJobId('');
    }
  }

  async function submitApplication(event, jobId) {
    event.preventDefault();
    if (!supabase || busyJobId) return;
    const cleanText = applicationText.trim();

    setBusyJobId(jobId);
    setFeedback(null);
    try {
      const { error } = await supabase.rpc('submit_hiring_application', {
        p_job_id: jobId,
        p_application_text: cleanText,
      });
      if (error) throw error;
      setApplicationJobId('');
      setApplicationText('');
      setFeedback({ type: 'success', text: 'Your application was submitted.' });
      await loadHiringData();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not submit your application.' });
    } finally {
      setBusyJobId('');
    }
  }

  return (
    <section className="mx-auto max-w-4xl space-y-4 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div>
          <div className="flex items-center gap-2 text-white">
            <BriefcaseBusiness className="h-5 w-5 text-cyan-300" />
            <h1 className="text-lg font-bold">Campus Hiring</h1>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Request Admin clearance before submitting any application. 
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((open) => !open)}
          className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-600"
        >
          {showForm ? 'Close form' : 'Post a job'}
        </button>
      </header>

      <Feedback feedback={feedback} />

      {showForm && (
        <form onSubmit={handleCreateJob} className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-4">
          <h2 className="text-sm font-semibold text-white">Create a job opening</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-300">
              Role / title
              <input
                required
                minLength={2}
                maxLength={120}
                value={roleTitle}
                onChange={(event) => setRoleTitle(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
              />
            </label>
            <label className="block text-xs text-slate-300">
              Organization / poster
              <input
                required
                minLength={2}
                maxLength={120}
                value={organization}
                onChange={(event) => setOrganization(event.target.value)}
                placeholder="Organization or anonymous posting name"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
              />
            </label>
            <label className="block text-xs text-slate-300 sm:col-span-2">
              Pay / rate
              <input
                required
                maxLength={80}
                value={payRate}
                onChange={(event) => setPayRate(event.target.value)}
                placeholder="e.g. KSh 500 per shift, negotiable"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
              />
            </label>
          </div>
          <label className="block text-xs text-slate-300">
            Description
            <textarea
              required
              minLength={10}
              maxLength={3000}
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <button
            type="submit"
            disabled={submittingJob}
            className="rounded-lg bg-cyan-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {submittingJob ? 'Publishing...' : 'Publish Opening'}
          </button>
        </form>
      )}

      {loading ? (
        <p className="py-8 text-center text-xs text-slate-400">Loading job openings...</p>
      ) : jobs.length === 0 ? (
        <p className="rounded-xl border border-slate-800 bg-[#070a18] p-6 text-center text-xs text-slate-400">
          No open roles have been posted yet.
        </p>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => {
            const clearance = clearanceByJob[job.id];
            const isOwnJob = myJobIds.has(job.id);
            const hasApplied = applications.has(job.id);
            return (
              <article key={job.id} className="space-y-3 rounded-xl border border-slate-800 bg-[#070a18] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-white">{job.role_title}</h2>
                    <p className="mt-1 text-xs text-cyan-200">{job.organization}</p>
                  </div>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1 text-[10px] text-emerald-200">
                    {job.pay_rate}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">
                  {job.description}
                </p>
                <p className="text-[10px] text-slate-500">Posted {new Date(job.created_at).toLocaleString()}</p>

                {!isOwnJob && job.is_approved && onMessageMember && (
                  <button
                    type="button"
                    onClick={() => messageEmployer(job)}
                    className="rounded-lg border border-cyan-500/40 px-3 py-1.5 text-[11px] font-semibold text-cyan-200"
                  >
                    Message employer
                  </button>
                )}

                {isOwnJob ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-400">
                      Your opening{job.is_approved ? '' : ' · Awaiting admin approval (not yet visible to others)'}
                    </p>
                    {job.is_approved &&
                      applicants.filter((a) => a.job_id === job.id).map((a) => (
                        <div key={a.applicant_id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 text-xs">
                          <p className="font-semibold text-white">{a.person?.full_name || a.person?.user_code || 'Applicant'}</p>
                          <p className="mt-1 whitespace-pre-wrap break-words text-slate-300">{a.application_text}</p>
                          {a.person?.user_code && onMessageMember && (
                            <button
                              type="button"
                              onClick={() =>
                                onMessageMember(
                                  a.person.user_code,
                                  `Hi, thanks for applying for "${job.role_title}" on KYU CONNECT. I'd like to share more details with you.`,
                                )
                              }
                              className="mt-2 rounded-lg bg-cyan-700 px-3 py-1 text-[11px] font-semibold text-white"
                            >
                              Message applicant
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                ) : hasApplied ? (
                  <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Application submitted
                  </p>
                ) : clearance === 'pending' ? (
                  <p className="flex items-center gap-1.5 text-[11px] text-amber-200">
                    <Clock3 className="h-3.5 w-3.5" /> Waiting for Admin Approval
                  </p>
                ) : clearance === 'denied' ? (
                  <p className="text-[11px] text-rose-300">Admin clearance was not approved.</p>
                ) : clearance === 'approved' ? (
                  <div className="space-y-2">
                    {applicationJobId === job.id ? (
                      <form onSubmit={(event) => submitApplication(event, job.id)} className="space-y-2">
                        <label className="block text-xs text-slate-300">
                          Application note
                          <textarea
                            required
                            maxLength={2000}
                            rows={3}
                            value={applicationText}
                            onChange={(event) => setApplicationText(event.target.value)}
                            className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
                          />
                        </label>
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={busyJobId === job.id || !applicationText.trim()}
                            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            {busyJobId === job.id ? 'Submitting...' : 'Submit Application'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setApplicationJobId('')}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setApplicationJobId(job.id)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        Apply Now
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyJobId === job.id || isAdmin}
                    onClick={() => requestClearance(job.id)}
                    className="rounded-lg border border-cyan-500/40 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 disabled:opacity-50"
                  >
                    {busyJobId === job.id
                      ? 'Requesting...'
                      : 'Request Admin Clearance to Apply'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function HiringClearanceAdminQueue() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyRequestId, setBusyRequestId] = useState('');
  const [feedback, setFeedback] = useState(null);

  const loadQueue = useCallback(async () => {
    if (!supabase || !isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data: requestRows, error: requestError } = await supabase
      .from('hiring_clearance_requests')
      .select('id, job_id, applicant_id, requested_at')
      .eq('status', 'pending')
      .order('requested_at', { ascending: true });
    if (requestError) {
      setFeedback({ type: 'error', text: requestError.message || 'Could not load clearance requests.' });
      setRequests([]);
      setLoading(false);
      return;
    }

    if (!requestRows?.length) {
      setRequests([]);
      setLoading(false);
      return;
    }

    const [jobsResult, profilesResult] = await Promise.all([
      supabase
        .from('hiring_jobs')
        .select('id, role_title, organization')
        .in('id', requestRows.map((request) => request.job_id)),
      supabase
        .from('profiles')
        .select('id, user_code')
        .in('id', requestRows.map((request) => request.applicant_id)),
    ]);
    if (jobsResult.error || profilesResult.error) {
      const error = jobsResult.error || profilesResult.error;
      setFeedback({ type: 'error', text: error.message || 'Could not load clearance details.' });
      setRequests([]);
    } else {
      const jobsById = Object.fromEntries((jobsResult.data || []).map((job) => [job.id, job]));
      const profilesById = Object.fromEntries(
        (profilesResult.data || []).map((member) => [member.id, member])
      );
      setRequests(requestRows.map((request) => ({
        ...request,
        job: jobsById[request.job_id],
        applicantCode: profilesById[request.applicant_id]?.user_code || 'KYU member',
      })));
      setFeedback(null);
    }
    setLoading(false);
  }, [isAdmin]);

  useEffect(() => {
    Promise.resolve().then(loadQueue);
  }, [loadQueue]);

  async function reviewRequest(requestId, decision) {
    if (!supabase || !isAdmin || busyRequestId) return;
    setBusyRequestId(requestId);
    setFeedback(null);
    const { error } = await supabase.rpc('admin_review_hiring_clearance', {
      p_request_id: requestId,
      p_decision: decision,
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not review this request.' });
    } else {
      setFeedback({ type: 'success', text: `Clearance ${decision}.` });
      await loadQueue();
    }
    setBusyRequestId('');
  }

  if (!isAdmin) return null;
  return (
    <>
    <PendingJobApprovals />
    <section className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-cyan-300" />
        <h2 className="text-sm font-semibold text-white">Hiring Clearance Requests</h2>
      </div>
      <Feedback feedback={feedback} />
      {loading ? (
        <p className="text-xs text-slate-400">Loading clearance requests...</p>
      ) : requests.length === 0 ? (
        <p className="text-xs text-slate-400">No hiring clearance requests are waiting.</p>
      ) : (
        <div className="space-y-2">
          {requests.map((request) => (
            <article key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div>
                <p className="text-xs font-semibold text-white">
                  {request.job?.role_title || 'Job opening'}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {request.job?.organization || 'Organization'} · Applicant {request.applicantCode}
                </p>
                <p className="mt-1 text-[10px] text-slate-500">
                  Requested {new Date(request.requested_at).toLocaleString()}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyRequestId)}
                  onClick={() => reviewRequest(request.id, 'approved')}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  {busyRequestId === request.id ? 'Saving...' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyRequestId)}
                  onClick={() => reviewRequest(request.id, 'denied')}
                  className="rounded-lg bg-rose-900 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  Deny
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
    </>
  );
}


function PendingJobApprovals() {
  const [jobs, setJobs] = useState([]);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('admin_list_pending_hiring_jobs');
    setJobs(data || []);
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  async function decide(jobId, approved) {
    const { error } = await supabase.rpc('admin_set_hiring_job_approval', { p_job_id: jobId, p_approved: approved });
    setMessage(error ? error.message : approved ? 'Job approved.' : 'Job unapproved.');
    await load();
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-cyan-300" />
        <h2 className="text-sm font-semibold text-white">Job openings awaiting approval</h2>
      </div>
      {message && <p className="text-xs text-slate-300">{message}</p>}
      {jobs.length === 0 ? (
        <p className="text-xs text-slate-400">No openings are waiting for approval.</p>
      ) : (
        jobs.map((job) => (
          <article key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div>
              <p className="text-xs font-semibold text-white">{job.role_title}</p>
              <p className="mt-1 text-[11px] text-slate-400">{job.organization} · {job.pay_rate} · Employer {job.employer_code}</p>
            </div>
            <button
              type="button"
              onClick={() => decide(job.id, true)}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white"
            >
              Approve
            </button>
          </article>
        ))
      )}
    </section>
  );
}
