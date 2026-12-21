import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import Toast from './Toast';

const PURPOSE_LABELS = {
  contact_exchange: 'Contact exchange',
  marketplace_escrow: 'Marketplace escrow fee',
  marketplace_sale: 'Marketplace item price',
  event_entry: 'Event entry',
};

// Member side: "I have made the payment" -> paste the M-Pesa / bank transaction ID or full message.
export default function PaymentProofBox({ purpose, entityId }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [toast, setToast] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (!supabase || sending) return;
    setSending(true);
    const { error } = await supabase.rpc('submit_payment_proof', {
      p_purpose: purpose,
      p_entity_id: entityId,
      p_proof: text,
    });
    setSending(false);
    if (error) {
      setToast({ type: 'error', text: error.message });
      return;
    }
    setSent(true);
    setOpen(false);
    setText('');
    setToast({ type: 'success', text: 'Thanks! Your payment details were sent. An admin will review and confirm shortly.' });
  }

  return (
    <div className="space-y-2">
      <Toast message={toast?.text} type={toast?.type} onClose={() => setToast(null)} />
      {sent && !open ? (
        <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Payment details sent. Waiting for admin review.
          <button type="button" onClick={() => setOpen(true)} className="ml-1 underline">Edit</button>
        </p>
      ) : open ? (
        <form onSubmit={submit} className="space-y-2">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            maxLength={1000}
            required
            placeholder="Paste the M-Pesa / bank transaction ID or the full confirmation message"
            className="w-full rounded-lg border border-slate-700 bg-[#070a18] px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={sending || text.trim().length < 5}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
            >
              {sending ? 'Sending...' : 'Send for admin review'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-600 px-3 py-1.5 text-[11px] text-slate-300">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-emerald-500/40 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-950/30"
        >
          I have made the payment
        </button>
      )}
    </div>
  );
}

// Admin side: pending payment confirmations.
export function PaymentProofsAdminQueue() {
  const [proofs, setProofs] = useState([]);
  const [toast, setToast] = useState(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('admin_list_payment_proofs');
    setProofs(data || []);
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  async function review(id, approve) {
    const { error } = await supabase.rpc('admin_review_payment_proof', { p_proof_id: id, p_approve: approve, p_note: null });
    setToast(error ? { type: 'error', text: error.message } : { type: 'success', text: approve ? 'Payment confirmed.' : 'Payment rejected.' });
    await load();
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
      <Toast message={toast?.text} type={toast?.type} onClose={() => setToast(null)} />
      <h2 className="text-sm font-semibold text-white">Payments awaiting confirmation ({proofs.length})</h2>
      {proofs.length === 0 ? (
        <p className="text-xs text-slate-400">No payment details are waiting for review.</p>
      ) : (
        proofs.map((proof) => (
          <article key={proof.id} className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
            <p className="font-semibold text-white">
              {PURPOSE_LABELS[proof.purpose] || proof.purpose} · {proof.full_name || proof.user_code} ({proof.user_code})
            </p>
            <p className="whitespace-pre-wrap break-words rounded-lg bg-[#0d1126] p-2 text-slate-200">{proof.proof_text}</p>
            <p className="text-[10px] text-slate-500">{new Date(proof.created_at).toLocaleString()}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => review(proof.id, true)} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white">
                Confirm payment
              </button>
              <button type="button" onClick={() => review(proof.id, false)} className="rounded-lg border border-rose-500/40 px-3 py-1.5 text-[11px] text-rose-200">
                Reject
              </button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}
