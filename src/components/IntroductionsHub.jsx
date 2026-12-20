import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, HeartHandshake, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';
import { getPaylorPaymentStatus, startPaylorPayment } from '../lib/payments';

export default function IntroductionsHub({ members = [], initialTargetId = '' }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [targetId, setTargetId] = useState(initialTargetId);
  const [introMessage, setIntroMessage] = useState('');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [requests, setRequests] = useState([]);
  const [profilesById, setProfilesById] = useState({});
  const [contactDetailsByRequest, setContactDetailsByRequest] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [watchingReference, setWatchingReference] = useState('');

  const fetchRequests = useCallback(async () => {
    if (!supabase || !user) return null;
    const [requestResult, memberResult] = await Promise.all([
      supabase
        .from('introduction_requests')
        .select('id, requester_id, target_id, intro_message, amount_kes, status, created_at')
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, user_code'),
    ]);

    return { requestResult, memberResult };
  }, [user]);

  const applyRequestResults = useCallback(({ requestResult, memberResult }) => {
    const loadError = requestResult.error || memberResult.error;
    if (loadError) {
      setFeedback({ type: 'error', text: loadError.message || 'Could not load introduction requests.' });
      setRequests([]);
      setProfilesById({});
    } else {
      const byId = {};
      (memberResult.data || []).forEach((member) => {
        byId[member.id] = member;
      });
      setProfilesById(byId);
      setRequests(requestResult.data || []);
    }
  }, []);

  const loadRequests = useCallback(async () => {
    try {
      const result = await fetchRequests();
      if (result) applyRequestResults(result);
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not load introduction requests.' });
    } finally {
      setLoading(false);
    }
  }, [applyRequestResults, fetchRequests]);

  useEffect(() => {
    let active = true;
    fetchRequests()
      .then((result) => {
        if (active && result) applyRequestResults(result);
      })
      .catch((error) => {
        if (active) {
          setFeedback({ type: 'error', text: error.message || 'Could not load introduction requests.' });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyRequestResults, fetchRequests]);

  useEffect(() => {
    if (!watchingReference) return undefined;
    let active = true;
    let timer;
    let attempts = 0;

    async function checkStatus() {
      try {
        const payment = await getPaylorPaymentStatus(watchingReference);
        if (!active) return;
        if (payment.status === 'completed') {
          setWatchingReference('');
          setFeedback({ type: 'success', text: 'Payment confirmed. Your request is now with the admin team for review.' });
          await loadRequests();
          return;
        }
        if (payment.status === 'failed') {
          setWatchingReference('');
          setFeedback({ type: 'error', text: `Payment was not completed${payment.failure_reason ? ` (${payment.failure_reason})` : ''}. You can try the payment prompt again.` });
          await loadRequests();
          return;
        }
      } catch {
        if (!active) return;
      }

      attempts += 1;
      if (attempts >= 18) {
        setWatchingReference('');
        setFeedback({
          type: 'error',
          text: 'Payment confirmation is taking longer than expected. Do not pay again; use the request below to check or retry.',
        });
        await loadRequests();
        return;
      }
      timer = setTimeout(checkStatus, 5000);
    }

    checkStatus();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [watchingReference, loadRequests]);

  async function sendContactExchangePayment(requestId) {
    if (!paymentPhone.trim()) {
      setFeedback({ type: 'error', text: 'Enter the M-Pesa number that should receive the KES 100 payment prompt.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const payment = await startPaylorPayment({
        purpose: 'contact_exchange',
        entityId: requestId,
        phone: paymentPhone,
      });
      if (payment.status === 'completed') {
        setFeedback({ type: 'success', text: 'Payment confirmed. Your request is now with the admin team for review.' });
        await loadRequests();
      } else {
        setWatchingReference(payment.reference);
        setFeedback({
          type: 'success',
          text: 'Payment request is pending. Approve the prompt if it appears; admin review starts after confirmation. Do not start another payment.',
        });
      }
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not start the payment prompt.' });
      await loadRequests();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateIntro(event) {
    event.preventDefault();
    if (!supabase || !user || !targetId) {
      setFeedback({ type: 'error', text: 'Choose a member ID for this request.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const validation = await validateUserText(supabase, 'introduction', introMessage.trim());
      if (!validation.allowed) {
        setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
        return;
      }

      const { data: requestId, error } = await supabase.rpc('request_member_introduction', {
        p_target_id: targetId,
        p_intro_message: introMessage.trim(),
      });
      if (error) throw error;

      setIntroMessage('');
      await loadRequests();
      await sendContactExchangePayment(requestId);
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not submit this request.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleShowContactDetails(requestId) {
    setFeedback(null);
    const { data, error } = await supabase.rpc('admin_get_contact_exchange_details', {
      p_request_id: requestId,
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not load contact details.' });
      return;
    }
    setContactDetailsByRequest((current) => ({ ...current, [requestId]: data?.[0] || null }));
  }

  async function handleAdminDecision(requestId, status) {
    if (!supabase || !isAdmin) return;
    const { error } = await supabase.rpc('admin_update_intro_request', {
      p_request_id: requestId,
      p_status: status,
    });
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not update the request.' });
      return;
    }
    setFeedback({ type: 'success', text: 'Introduction request updated.' });
    await loadRequests();
  }

  const visibleRequests = requests.filter(
    (request) => isAdmin || request.requester_id === user?.id || request.target_id === user?.id
  );

  return (
    <section className="mx-auto max-w-3xl space-y-4 text-sm">
      <header className="rounded-xl border border-slate-800 bg-[#070a18] p-4">
        <div className="flex items-center gap-2 text-white">
          <HeartHandshake className="h-5 w-5 text-pink-300" />
          <h1 className="font-semibold">Umalaya Contact Exchange</h1>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          After both members agree to meet, request an admin-assisted contact exchange for KES 100.
          A verified payment is required before admin review. Contact details remain hidden from
          members; only an admin can view saved profile numbers to coordinate an approved exchange.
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

      <form onSubmit={handleCreateIntro} className="space-y-3 rounded-xl border border-slate-800 bg-[#070a18] p-4">
        <label className="block text-xs text-slate-300">
          Member
          <select
            required
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0d1126] px-3 py-2 text-xs text-white"
          >
            <option value="">Choose anonymous ID</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.user_code || 'KyU member'}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-slate-300">
          Introduction note
          <textarea
            required
            rows={3}
            maxLength={280}
            value={introMessage}
            onChange={(event) => setIntroMessage(event.target.value)}
            placeholder="Write a short in-app introduction request. Do not include contact details."
            className="mt-1 w-full resize-y rounded-lg border border-slate-800 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500"
          />
        </label>
        <label className="block text-xs text-slate-300">
          M-Pesa number for the KES 100 prompt
          <input
            required
            type="tel"
            autoComplete="tel"
            value={paymentPhone}
            onChange={(event) => setPaymentPhone(event.target.value)}
            placeholder="e.g. 0712345678"
            className="mt-1 w-full rounded-lg border border-slate-800 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500"
          />
        </label>
        <p className="text-[11px] text-slate-400">
          Submit only after both people have agreed. Paylor will prompt the number above; do not share
          anyone's contact details in the note. {CONTACT_SHARING_NOTICE}
        </p>
        <button
          type="submit"
          disabled={submitting || Boolean(watchingReference)}
          className="rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          {submitting ? 'Submitting...' : 'Request Contact Exchange · KES 100'}
        </button>
      </form>

      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {isAdmin ? 'Admin introduction queue' : 'Your introduction requests'}
        </h2>
        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading requests...</p>
        ) : visibleRequests.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-[#070a18] p-5 text-center text-xs text-slate-400">
            No introduction requests yet.
          </p>
        ) : (
          visibleRequests.map((request) => {
            const isRequester = request.requester_id === user?.id;
            const requesterCode = profilesById[request.requester_id]?.user_code || 'KyU member';
            const targetCode = profilesById[request.target_id]?.user_code || 'KyU member';
            return (
              <article key={request.id} className="space-y-2 rounded-xl border border-slate-800 bg-[#070a18] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">
                    {isAdmin
                      ? `${requesterCode} → ${targetCode}`
                      : isRequester ? `To ${targetCode}` : `From ${requesterCode}`}
                  </p>
                  <span className="rounded-full border border-purple-500/30 bg-purple-950/50 px-2.5 py-0.5 text-[10px] text-purple-200">
                    {request.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#0d1126] p-2.5 text-xs text-slate-300">
                  {request.intro_message}
                </p>
                {request.status === 'approved' && (
                  <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Approved. An admin will coordinate the contact exchange privately.
                  </p>
                )}
                {request.status === 'pending_payment' && isRequester && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5">
                    <span className="text-[11px] text-amber-200">KES 100 payment required before admin review.</span>
                    <button
                      type="button"
                      disabled={submitting || Boolean(watchingReference)}
                      onClick={() => sendContactExchangePayment(request.id)}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    >
                      {submitting ? 'Sending prompt...' : 'Send / Retry M-Pesa Prompt'}
                    </button>
                  </div>
                )}
                {isAdmin && request.status === 'under_review' && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-amber-200">
                      Confirm both members agreed before approving. Saved contacts become available only after approval.
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleAdminDecision(request.id, 'approved')}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdminDecision(request.id, 'declined')}
                        className="rounded-lg bg-rose-900 px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}
                {isAdmin && request.status === 'approved' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => handleShowContactDetails(request.id)}
                      className="rounded-lg border border-indigo-400/40 px-3 py-1.5 text-[11px] font-semibold text-indigo-200"
                    >
                      View saved contacts
                    </button>
                    {contactDetailsByRequest[request.id] && (
                      <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/30 p-2.5 text-[11px] text-indigo-100">
                        <p>{contactDetailsByRequest[request.id].requester_name}: {contactDetailsByRequest[request.id].requester_phone || 'No saved WhatsApp number'}</p>
                        <p>{contactDetailsByRequest[request.id].target_name}: {contactDetailsByRequest[request.id].target_phone || 'No saved WhatsApp number'}</p>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </section>
  );
}
