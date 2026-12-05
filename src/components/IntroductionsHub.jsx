import { useEffect, useState, useCallback } from 'react';
import {
  HeartHandshake,
  Smartphone,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  AlertCircle,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

// Fallback M-Pesa number (also reads active channel from admin_payment_channels if set)
const DEFAULT_ADMIN_MPESA = '0717578720';

const STATUS_BADGES = {
  pending_payment: {
    label: 'Awaiting KES 300 M-Pesa',
    className: 'bg-amber-950/60 border-amber-500/40 text-amber-300',
  },
  under_review: {
    label: 'Admin Confirming Both Parties',
    className: 'bg-purple-950/70 border-purple-500/40 text-purple-300',
  },
  approved: {
    label: 'Confirmed & Contacts Exchanged',
    className: 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300',
  },
  declined: {
    label: 'Declined',
    className: 'bg-rose-950/60 border-rose-500/40 text-rose-300',
  },
};

export default function IntroductionsHub({ members = [], preselectedTargetId = '' }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [targetId, setTargetId] = useState(preselectedTargetId);
  const [connectionType, setConnectionType] = useState('Hook-up');
  const [introMessage, setIntroMessage] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaCode, setMpesaCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [adminMpesaNumber, setAdminMpesaNumber] = useState(DEFAULT_ADMIN_MPESA);
  const [adminChannelLabel, setAdminChannelLabel] = useState('KYU CONNECT M-Pesa');
  const [copiedNumber, setCopiedNumber] = useState(false);

  const [requests, setRequests] = useState([]);
  const [profilesMap, setProfilesMap] = useState({});
  const [loadingRequests, setLoadingRequests] = useState(true);

  useEffect(() => {
    if (preselectedTargetId) {
      setTargetId(preselectedTargetId);
    }
  }, [preselectedTargetId]);

  const loadData = useCallback(async () => {
    if (!supabase || !user) return;
    setLoadingRequests(true);

    const [{ data: reqData }, { data: profData }, { data: channelData }] = await Promise.all([
      supabase
        .from('introduction_requests')
        .select('*')
        .order('created_at', { ascending: false }),
      supabase
        .from('profiles')
        .select('id, user_code, username, full_name, course, year_of_study, school_faculty'),
      supabase
        .from('admin_payment_channels')
        .select('*')
        .eq('is_active', true)
        .limit(1)
        .maybeSingle(),
    ]);

    if (channelData?.account_number) {
      setAdminMpesaNumber(channelData.account_number);
      setAdminChannelLabel(channelData.channel_name || 'KYU CONNECT M-Pesa');
    }

    const map = {};
    (profData || []).forEach((p) => {
      map[p.id] = p;
    });

    setProfilesMap(map);
    setRequests(reqData || []);
    setLoadingRequests(false);
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function handleCopyMpesa() {
    navigator.clipboard?.writeText(adminMpesaNumber);
    setCopiedNumber(true);
    setTimeout(() => setCopiedNumber(false), 2000);
  }

  async function handleCreateIntro(e) {
    e.preventDefault();
    if (!supabase || !user) return;
    setFeedback(null);

    if (!targetId) {
      setFeedback({ type: 'error', text: 'Select the partner you agreed with in Umalaya.' });
      return;
    }

    const cleanCode = mpesaCode.trim().toUpperCase();
    const initialStatus = cleanCode ? 'under_review' : 'pending_payment';

    setSubmitting(true);
    const { error } = await supabase.from('introduction_requests').insert({
      requester_id: user.id,
      target_id: targetId,
      intro_message: `[${connectionType} • KES 300] ${introMessage.trim()}`,
      mpesa_phone: mpesaPhone.trim() || null,
      mpesa_code: cleanCode || null,
      amount_kes: 300,
      status: initialStatus,
    });
    setSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setIntroMessage('');
    setMpesaCode('');
    setFeedback({
      type: 'success',
      text: cleanCode
        ? 'KES 300 M-Pesa confirmation submitted! Admin will confirm with both parties and exchange contacts.'
        : 'Hook-up intro queued. Pay KES 300 to the M-Pesa number above and attach your M-Pesa code.',
    });
    await loadData();
  }

  async function handleSubmitMpesaCode(requestId, codeValue, phoneValue) {
    if (!supabase || !codeValue.trim()) return;
    const { error } = await supabase
      .from('introduction_requests')
      .update({
        mpesa_code: codeValue.trim().toUpperCase(),
        mpesa_phone: phoneValue.trim() || null,
        status: 'under_review',
      })
      .eq('id', requestId);

    if (!error) {
      await loadData();
    }
  }

  async function handleAdminDecision(requestId, nextStatus) {
    if (!supabase || !isAdmin) return;
    const { error } = await supabase
      .from('introduction_requests')
      .update({
        status: nextStatus,
        admin_notes:
          nextStatus === 'approved'
            ? 'KES 300 verified & both parties confirmed — contacts exchanged by Admin.'
            : 'Declined after admin review.',
      })
      .eq('id', requestId);

    if (!error) {
      await loadData();
    }
  }

  return (
    <div className="space-y-4 text-sm max-h-[34rem] overflow-y-auto pr-1">
      {/* Copyable M-Pesa Payment Card */}
      <div className="rounded-xl bg-[#070a18] border border-pink-500/40 p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-pink-300 font-semibold text-xs">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>Hook-up / Night Out Contact Unlock (KES 300)</span>
          </div>
          <span className="rounded-full bg-pink-950/70 border border-pink-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-pink-300">
            KES 300
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          1. Chat in <strong>Umalaya</strong> first until <strong>both of you agree</strong> on a
          hook-up or night out.
          <br />
          2. Copy the M-Pesa number below, send <strong>KES 300</strong>, and submit your M-Pesa
          code.
          <br />
          3. Admin confirms consent with both parties and exchanges your contacts privately.
        </p>

        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#0d1126] border border-purple-500/30 px-3.5 py-2.5">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-400">
              {adminChannelLabel} • Send KES 300
            </p>
            <p className="text-sm font-mono font-bold text-white tracking-wide">
              {adminMpesaNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyMpesa}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 transition cursor-pointer"
          >
            {copiedNumber ? (
              <>
                <Check className="h-3.5 w-3.5" /> Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" /> Copy Number
              </>
            )}
          </button>
        </div>
      </div>

      {/* Request Form */}
      <form
        onSubmit={handleCreateIntro}
        className="rounded-xl bg-[#070a18] border border-slate-800 p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Agreed Partner</label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
            >
              <option value="">-- Choose student --</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.user_code || `@${m.username || 'member'}`})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Plan Type</label>
            <select
              value={connectionType}
              onChange={(e) => setConnectionType(e.target.value)}
              className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
            >
              <option value="Hook-up">Hook-up</option>
              <option value="Night Out">Night Out</option>
              <option value="Hook-up & Night Out">Hook-up &amp; Night Out</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-300 mb-1">Agreement Note for Admin</label>
          <textarea
            rows={2}
            required
            maxLength={280}
            value={introMessage}
            onChange={(e) => setIntroMessage(e.target.value)}
            placeholder="Confirm you both agreed in Umalaya chat and state your preferred contact method..."
            className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none resize-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Your M-Pesa Phone</label>
            <div className="relative">
              <Smartphone className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="tel"
                value={mpesaPhone}
                onChange={(e) => setMpesaPhone(e.target.value)}
                placeholder="0712 345 678"
                className="w-full rounded-xl bg-[#0d1126] border border-slate-800 pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              M-Pesa Code (KES 300)
            </label>
            <input
              type="text"
              maxLength={20}
              value={mpesaCode}
              onChange={(e) => setMpesaCode(e.target.value)}
              placeholder="e.g., TKL89M4P2Q"
              className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white uppercase placeholder:normal-case placeholder-slate-500 focus:border-purple-500 focus:outline-none"
            />
          </div>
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

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 py-2.5 font-semibold text-white shadow-lg shadow-purple-700/30 hover:opacity-95 disabled:opacity-50 transition cursor-pointer flex items-center justify-center gap-2"
        >
          <HeartHandshake className="h-4 w-4" />
          {submitting ? 'Submitting...' : 'Submit KES 300 Hook-up / Night Out Request'}
        </button>
      </form>

      {/* Requests Tracker */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {isAdmin ? 'Admin Queue — Confirm Both Parties & Exchange Contacts' : 'Your Hook-up & Night Out Requests'}
        </h3>

        {loadingRequests ? (
          <p className="text-xs text-purple-300 py-4 text-center">Loading requests...</p>
        ) : requests.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center rounded-xl bg-[#070a18] border border-slate-800">
            No hook-up or night out requests yet.
          </p>
        ) : (
          requests.map((req) => (
            <IntroRequestCard
              key={req.id}
              req={req}
              currentUserId={user.id}
              isAdmin={isAdmin}
              requester={profilesMap[req.requester_id]}
              target={profilesMap[req.target_id]}
              onAttachMpesa={handleSubmitMpesaCode}
              onAdminDecision={handleAdminDecision}
            />
          ))
        )}
      </div>
    </div>
  );
}

function IntroRequestCard({
  req,
  currentUserId,
  isAdmin,
  requester,
  target,
  onAttachMpesa,
  onAdminDecision,
}) {
  const [codeInput, setCodeInput] = useState(req.mpesa_code || '');
  const [phoneInput, setPhoneInput] = useState(req.mpesa_phone || '');

  const isRequester = req.requester_id === currentUserId;
  const badge = STATUS_BADGES[req.status] || STATUS_BADGES.pending_payment;

  return (
    <div className="rounded-xl bg-[#070a18] border border-slate-800 p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-white">
            {isRequester
              ? `To: ${target?.full_name || 'KyU Student'} (${target?.user_code || ''})`
              : `From: ${requester?.full_name || 'KyU Student'} → ${target?.full_name || 'You'}`}
          </p>
          <p className="text-[11px] text-slate-400">
            Fee: KES {req.amount_kes || 300} • M-Pesa: {req.mpesa_code || 'Not submitted yet'}
          </p>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${badge.className}`}>
          {badge.label}
        </span>
      </div>

      <p className="text-xs text-slate-300 bg-[#0d1126] rounded-lg p-2.5 border border-slate-800/80">
        {req.intro_message}
      </p>

      {isRequester && req.status === 'pending_payment' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="M-Pesa phone"
            className="flex-1 min-w-[110px] rounded-lg bg-[#0d1126] border border-slate-700 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="M-Pesa code"
            className="flex-1 min-w-[110px] rounded-lg bg-[#0d1126] border border-slate-700 px-2.5 py-1.5 text-xs text-white uppercase"
          />
          <button
            type="button"
            onClick={() => onAttachMpesa(req.id, codeInput, phoneInput)}
            className="rounded-lg bg-purple-600 hover:bg-purple-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            Confirm KES 300
          </button>
        </div>
      )}

      {req.status === 'approved' && (
        <div className="rounded-lg bg-emerald-950/35 border border-emerald-500/30 p-2.5 text-xs text-emerald-200 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
            <ShieldCheck className="h-4 w-4" /> Both Parties Confirmed — Contacts Exchanged
          </div>
          <p className="text-[11px] text-emerald-200/90">
            Admin has confirmed mutual agreement and shared your contacts privately. Keep it safe and
            respectful!
          </p>
        </div>
      )}

      {isAdmin && req.status === 'under_review' && (
        <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
          <Clock className="h-3.5 w-3.5 text-purple-300" />
          <span className="text-[11px] text-slate-400 mr-auto">
            Confirm both parties &amp; KES 300:
          </span>
          <button
            type="button"
            onClick={() => onAdminDecision(req.id, 'approved')}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Exchange
          </button>
          <button
            type="button"
            onClick={() => onAdminDecision(req.id, 'declined')}
            className="inline-flex items-center gap-1 rounded-lg bg-rose-600/80 hover:bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
          >
            <XCircle className="h-3.5 w-3.5" /> Decline
          </button>
        </div>
      )}
    </div>
  );
}