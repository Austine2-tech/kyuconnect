import { useEffect, useState, useCallback } from 'react';
import {
  Send,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  XCircle,
  Plus,
  Trash2,
  Wallet,
  PhoneCall,
  Mail,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const STATUS_STYLES = {
  pending_payment: 'bg-amber-950/60 border-amber-500/40 text-amber-300',
  under_review: 'bg-purple-950/60 border-purple-500/40 text-purple-300',
  approved: 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300',
  declined: 'bg-rose-950/60 border-rose-500/40 text-rose-300',
};

const DEFAULT_FALLBACK_CHANNEL = {
  id: 'default-austine',
  recipient_name: 'Austine Otieno',
  mpesa_phone: '0717578720',
  instructions:
    'Send KES 50 via M-Pesa Send Money to Austine Otieno (0717578720), then enter your confirmation code below.',
  is_active: true,
};

export default function IntroductionsHub({ members = [], preselectedTargetId = '' }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [targetId, setTargetId] = useState(preselectedTargetId || '');
  const [introMessage, setIntroMessage] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaCode, setMpesaCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [paymentChannels, setPaymentChannels] = useState([DEFAULT_FALLBACK_CHANNEL]);
  const [channelName, setChannelName] = useState(profile?.full_name || 'Austine Otieno');
  const [channelPhone, setChannelPhone] = useState('0717578720');
  const [channelNote, setChannelNote] = useState(
    'Send KES 50 via M-Pesa Send Money, then enter your confirmation code.'
  );
  const [savingChannel, setSavingChannel] = useState(false);
  const [channelFeedback, setChannelFeedback] = useState(null);

  const [myRequests, setMyRequests] = useState([]);
  const [adminQueue, setAdminQueue] = useState([]);
  const [adminReports, setAdminReports] = useState([]);
  const [loadingLists, setLoadingLists] = useState(true);

  useEffect(() => {
    if (preselectedTargetId) {
      setTargetId(preselectedTargetId);
    } else if (!targetId && members.length > 0) {
      setTargetId(members[0].id);
    }
  }, [preselectedTargetId, members, targetId]);

  const memberNameMap = Object.fromEntries(members.map((m) => [m.id, m]));

  const loadData = useCallback(async () => {
    if (!supabase || !user) return;
    setLoadingLists(true);

    const [{ data: channelsData }, { data: sentData }] = await Promise.all([
      supabase
        .from('admin_payment_channels')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: true }),
      supabase
        .from('introduction_requests')
        .select('*')
        .or(`requester_id.eq.${user.id},target_id.eq.${user.id}`)
        .order('created_at', { ascending: false }),
    ]);

    if (channelsData && channelsData.length > 0) {
      setPaymentChannels(channelsData);
    } else {
      setPaymentChannels([DEFAULT_FALLBACK_CHANNEL]);
    }

    setMyRequests(sentData || []);

    if (isAdmin) {
      const [{ data: allReqs }, { data: allReports }] = await Promise.all([
        supabase
          .from('introduction_requests')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('safety_reports')
          .select('*')
          .order('created_at', { ascending: false }),
      ]);
      setAdminQueue(allReqs || []);
      setAdminReports(allReports || []);
    }

    setLoadingLists(false);
  }, [user, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAddPaymentChannel(e) {
    e.preventDefault();
    if (!supabase || !user || !isAdmin) return;

    setSavingChannel(true);
    setChannelFeedback(null);

    const { error } = await supabase.from('admin_payment_channels').insert({
      admin_id: user.id,
      recipient_name: channelName.trim(),
      mpesa_phone: channelPhone.trim(),
      instructions: channelNote.trim() || DEFAULT_FALLBACK_CHANNEL.instructions,
      is_active: true,
    });

    setSavingChannel(false);

    if (error) {
      setChannelFeedback({ type: 'error', text: error.message });
      return;
    }

    setChannelFeedback({
      type: 'success',
      text: `Saved M-Pesa channel for ${channelName.trim()} (${channelPhone.trim()}).`,
    });
    await loadData();
  }

  async function handleDeleteChannel(channelId) {
    if (!supabase || !isAdmin || channelId === 'default-austine') return;
    const { error } = await supabase.from('admin_payment_channels').delete().eq('id', channelId);
    if (!error) {
      await loadData();
    }
  }

  async function handleCreateIntro(e) {
    e.preventDefault();
    if (!supabase || !user) return;
    if (!targetId) {
      setFeedback({ type: 'error', text: 'Please select a campus member to request an introduction to.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    const cleanedCode = mpesaCode.trim().toUpperCase();
    const initialStatus = cleanedCode ? 'under_review' : 'pending_payment';

    const { error } = await supabase.from('introduction_requests').insert({
      requester_id: user.id,
      target_id: targetId,
      intro_message: introMessage.trim(),
      mpesa_phone: mpesaPhone.trim() || null,
      mpesa_code: cleanedCode || null,
      amount_kes: 50,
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
      text: cleanedCode
        ? 'Introduction request & M-Pesa code submitted for admin review!'
        : 'Introduction draft saved as pending payment. Add your M-Pesa code when ready.',
    });
    await loadData();
  }

  async function handleAdminDecision(requestId, nextStatus) {
    if (!supabase || !isAdmin) return;
    const note =
      nextStatus === 'approved'
        ? 'M-Pesa verified and introduction approved by KYU CONNECT admin.'
        : 'Request declined after admin review.';

    const { error } = await supabase
      .from('introduction_requests')
      .update({ status: nextStatus, admin_notes: note })
      .eq('id', requestId);

    if (!error) {
      await loadData();
    }
  }

  async function handleResolveReport(reportId) {
    if (!supabase || !isAdmin) return;
    const { error } = await supabase
      .from('safety_reports')
      .update({ status: 'resolved' })
      .eq('id', reportId);

    if (!error) {
      await loadData();
    }
  }

  return (
    <div className="space-y-6 text-sm max-h-[34rem] overflow-y-auto pr-1">
      {/* Student M-Pesa Payment Instructions Card */}
      <div className="rounded-xl bg-[#070a18] border border-pink-500/30 p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white font-semibold">
            <Wallet className="h-4 w-4 text-pink-400" />
            <span>M-Pesa Payment Instructions (KES 50)</span>
          </div>
          <span className="text-[11px] rounded-full bg-emerald-950/70 border border-emerald-500/30 px-2.5 py-0.5 text-emerald-300">
            Manual Verification
          </span>
        </div>

        <div className="space-y-2">
          {paymentChannels.map((ch) => (
            <div
              key={ch.id}
              className="rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs space-y-0.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-white font-semibold">
                  Receiver Name: <span className="text-pink-300">{ch.recipient_name}</span>
                </span>
                <span className="font-mono text-emerald-300 font-semibold">{ch.mpesa_phone}</span>
              </div>
              {ch.instructions && <p className="text-[11px] text-slate-400">{ch.instructions}</p>}
            </div>
          ))}
        </div>
      </div>

      {/* Request Form */}
      <form
        onSubmit={handleCreateIntro}
        className="rounded-xl bg-[#070a18] border border-purple-500/25 p-4 space-y-3.5"
      >
        <div className="flex items-center gap-2 text-white font-semibold">
          <Send className="h-4 w-4 text-pink-400" />
          <span>Request Admin-Assisted Introduction</span>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Admins review every request and verify M-Pesa before connecting members—keeping your
          direct contact details private until approved.
        </p>

        <div>
          <label className="block text-xs text-slate-300 mb-1">Select Verified Member</label>
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            disabled={members.length === 0}
            className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none disabled:opacity-50"
          >
            {members.length === 0 ? (
              <option value="">No other members in directory yet</option>
            ) : (
              members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} {m.course ? `(${m.course})` : ''}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-300 mb-1">Introduction Note</label>
          <textarea
            rows={2}
            required
            maxLength={300}
            value={introMessage}
            onChange={(e) => setIntroMessage(e.target.value)}
            placeholder="Why would you like to connect? (e.g., study group, shared interest, campus event)"
            className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none resize-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">M-Pesa Sender Phone</label>
            <div className="relative">
              <Smartphone className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="tel"
                value={mpesaPhone}
                onChange={(e) => setMpesaPhone(e.target.value)}
                placeholder="0712 345 678"
                className="w-full rounded-xl bg-[#0d1126] border border-slate-800 pl-9 pr-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">M-Pesa Transaction Code</label>
            <input
              type="text"
              maxLength={20}
              value={mpesaCode}
              onChange={(e) => setMpesaCode(e.target.value)}
              placeholder="e.g., TKL89M4P2Q"
              className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-white uppercase placeholder:normal-case placeholder-slate-500 focus:border-purple-500 focus:outline-none"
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
          disabled={submitting || members.length === 0}
          className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 py-2.5 font-semibold text-white shadow-lg shadow-purple-700/30 hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
        >
          {submitting ? 'Submitting Request...' : 'Submit Introduction Request'}
        </button>
      </form>

      {/* Student's Requests & Approved Contact Reveal */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Your Introduction Activity
        </h3>
        {loadingLists ? (
          <p className="text-xs text-purple-300 py-3">Loading requests...</p>
        ) : myRequests.length === 0 ? (
          <p className="text-xs text-slate-400 rounded-xl bg-[#070a18] border border-slate-800 p-4">
            No introduction requests yet. Send your first request above once you find a member you&apos;d like to meet.
          </p>
        ) : (
          myRequests.map((req) => {
            const otherId = req.requester_id === user.id ? req.target_id : req.requester_id;
            const otherMember = memberNameMap[otherId];
            const directionLabel = req.requester_id === user.id ? 'Sent to' : 'Introduction regarding';
            const isApproved = req.status === 'approved';
            return (
              <div
                key={req.id}
                className="rounded-xl bg-[#070a18] border border-slate-800 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    {directionLabel} {otherMember?.full_name || 'KyU Member'}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      STATUS_STYLES[req.status] || STATUS_STYLES.under_review
                    }`}
                  >
                    {req.status.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-xs text-slate-300">&ldquo;{req.intro_message}&rdquo;</p>

                {isApproved && otherMember && (
                  <div className="rounded-lg bg-emerald-950/30 border border-emerald-500/30 p-2.5 text-xs space-y-1">
                    <p className="text-[11px] font-semibold text-emerald-300">
                      Approved Connection — Verified Campus Contact
                    </p>
                    {otherMember.whatsapp_phone && (
                      <p className="text-white flex items-center gap-1.5">
                        <PhoneCall className="h-3.5 w-3.5 text-emerald-400" />
                        <span>{otherMember.whatsapp_phone}</span>
                      </p>
                    )}
                    {otherMember.kyu_email && (
                      <p className="text-slate-300 flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-purple-300" />
                        <span>{otherMember.kyu_email}</span>
                      </p>
                    )}
                    {!otherMember.whatsapp_phone && !otherMember.kyu_email && (
                      <p className="text-[11px] text-slate-300">
                        Approved by admin. Coordinate safely via campus channels.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-0.5">
                  {req.mpesa_code && (
                    <span className="inline-flex items-center gap-1 text-purple-300">
                      <Clock className="h-3 w-3" /> M-Pesa: {req.mpesa_code}
                    </span>
                  )}
                  {req.admin_notes && <span className="text-emerald-300">{req.admin_notes}</span>}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Admin Controls */}
      {isAdmin && (
        <div className="space-y-4 pt-2 border-t border-slate-800">
          <form
            onSubmit={handleAddPaymentChannel}
            className="rounded-xl bg-[#070a18] border border-purple-500/30 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-400">
              <Wallet className="h-4 w-4" />
              <span>Admin M-Pesa Numbers &amp; Names</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Registered M-Pesa Name</label>
                <input
                  type="text"
                  required
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  placeholder="e.g., Austine Otieno"
                  className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">M-Pesa Phone Number</label>
                <input
                  type="tel"
                  required
                  value={channelPhone}
                  onChange={(e) => setChannelPhone(e.target.value)}
                  placeholder="0717578720"
                  className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Payment Note</label>
              <input
                type="text"
                value={channelNote}
                onChange={(e) => setChannelNote(e.target.value)}
                className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              />
            </div>

            {channelFeedback && (
              <p
                className={`text-xs ${
                  channelFeedback.type === 'success' ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {channelFeedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingChannel}
              className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 px-3.5 py-2 text-xs font-semibold text-white transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {savingChannel ? 'Saving...' : 'Save Admin M-Pesa Channel'}
            </button>

            <div className="space-y-1.5 pt-1">
              {paymentChannels.map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-white">{ch.recipient_name}</span>{' '}
                    <span className="font-mono text-emerald-300">({ch.mpesa_phone})</span>
                  </div>
                  {ch.id !== 'default-austine' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteChannel(ch.id)}
                      className="text-slate-400 hover:text-rose-400 p-1 transition cursor-pointer"
                      title="Remove channel"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </form>

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-400">
              <ShieldCheck className="h-4 w-4" />
              <span>Admin Review Queue ({adminQueue.length})</span>
            </div>

            {adminQueue.map((item) => (
              <div
                key={item.id}
                className="rounded-xl bg-[#070a18] border border-purple-500/30 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-white font-medium">
                    {memberNameMap[item.requester_id]?.full_name || item.requester_id.slice(0, 8)} →{' '}
                    {memberNameMap[item.target_id]?.full_name || item.target_id.slice(0, 8)}
                  </span>
                  <span className="text-[11px] text-purple-300">{item.status}</span>
                </div>
                <p className="text-xs text-slate-300">{item.intro_message}</p>
                <p className="text-[11px] text-slate-400">
                  M-Pesa Code: <strong className="text-white">{item.mpesa_code || 'None'}</strong> •
                  Phone: <strong className="text-white">{item.mpesa_phone || 'N/A'}</strong> • KES{' '}
                  {item.amount_kes}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleAdminDecision(item.id, 'approved')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 px-3 py-1 text-xs font-medium text-white transition cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdminDecision(item.id, 'declined')}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600/80 hover:bg-rose-500 px-3 py-1 text-xs font-medium text-white transition cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Decline
                  </button>
                </div>
              </div>
            ))}

            {adminReports.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-rose-400">
                  Safety Reports ({adminReports.length})
                </p>
                {adminReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-xl bg-[#070a18] border border-rose-500/30 p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">{rep.reason}</span>
                      <span className="text-[11px] text-amber-300">{rep.status}</span>
                    </div>
                    {rep.details && <p className="text-slate-300">{rep.details}</p>}
                    {rep.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleResolveReport(rep.id)}
                        className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-white transition cursor-pointer"
                      >
                        Mark Resolved
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}