import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock3, Loader2, XCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { flushEmails, getPaylorPaymentStatus, startPaylorPayment } from '../lib/payments';
import { INPUT, PRIMARY, SECONDARY, SUCCESS, money } from '../lib/ui';

const PAY_TO = String(import.meta.env.VITE_PAYMENT_TILL || '').trim();
const STEPS = ['Prompt sent', 'Enter M-Pesa PIN', 'Confirmed'];
const MAX_CHECKS = 24;

function savedPhone() {
  try {
    return window.localStorage.getItem('kyu_mpesa_phone') || '';
  } catch {
    return '';
  }
}

function Notice({ tone, icon: Icon, spin, children }) {
  const tones = {
    good: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200',
    bad: 'border-rose-500/40 bg-rose-950/30 text-rose-200',
    wait: 'border-amber-500/40 bg-amber-950/30 text-amber-100',
  };
  return (
    <p role={tone === 'bad' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${tones[tone]}`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${spin ? 'animate-spin motion-reduce:animate-none' : ''}`} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/**
 * Pay for one thing: by M-Pesa prompt, or by pasting the code of a payment already made.
 * Both routes are verified by the server or database before anything is unlocked.
 */
const APPROVED = {
  contact_exchange: 'Payment automatically approved. You are on the waiting list and the admin has been reminded.',
  marketplace_escrow: 'Payment automatically approved. Your item is now listed.',
  ticket_listing: 'Payment automatically approved. Your tickets are now on sale.',
  job_posting: 'Payment automatically approved. Your job opening is now posted.',
  order: 'Payment automatically approved. The admin is holding your money until you receive your purchase.',
};

// M-Pesa reports an unreachable phone in technical words. Say what the member can do.
function explainFailure(reason) {
  if (/timeout|cannot be reached|unreachable/i.test(reason || '')) {
    return 'M-Pesa could not reach your phone. Unlock it, check it has signal, close any other M-Pesa or USSD screen, then try again. You can also pay directly and use "Already paid?".';
  }
  return reason || 'The payment was not completed.';
}

export default function PayBox({ purpose, entityId, amount, claimLabel = 'I have paid', codeOnly = false, onPaid }) {
  const [method, setMethod] = useState(codeOnly ? 'code' : 'prompt');
  const [phone, setPhone] = useState(savedPhone);
  const [proof, setProof] = useState('');
  const [phase, setPhase] = useState('idle'); // idle | sending | waiting | slow | paid | review | failed
  const [message, setMessage] = useState('');
  const [reference, setReference] = useState('');
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  const finish = useCallback(() => {
    setPhase('paid');
    setReference('');
    flushEmails();
    // Leave the confirmation on screen long enough to read before the list refreshes.
    window.setTimeout(() => onPaidRef.current?.(), 4000);
  }, []);

  useEffect(() => {
    if (!reference || phase !== 'waiting') return undefined;
    let active = true;
    let timer;
    let checks = 0;
    async function check() {
      try {
        const payment = await getPaylorPaymentStatus(reference);
        if (!active) return;
        if (payment.status === 'completed') return finish();
        if (payment.status === 'failed') {
          setPhase('failed');
          setMessage(explainFailure(payment.failure_reason));
          return undefined;
        }
      } catch (error) {
        if (!active) return undefined;
        setMessage(error.message);
      }
      checks += 1;
      if (checks >= MAX_CHECKS) setPhase('slow');
      else timer = window.setTimeout(check, 5000);
      return undefined;
    }
    timer = window.setTimeout(check, 4000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [reference, phase, finish]);

  async function sendPrompt(event) {
    event.preventDefault();
    setPhase('sending');
    setMessage('');
    try {
      const payment = await startPaylorPayment({ purpose, entityId, phone });
      try {
        window.localStorage.setItem('kyu_mpesa_phone', phone);
      } catch {
        // Remembering the number is only a convenience.
      }
      if (payment.status === 'completed') return finish();
      setReference(payment.reference);
      setPhase('waiting');
    } catch (error) {
      setPhase('failed');
      setMessage(explainFailure(error.message || 'Could not send the payment prompt.'));
    }
    return undefined;
  }

  async function submitProof(event) {
    event.preventDefault();
    setPhase('sending');
    setMessage('');
    const { data, error } = await supabase.rpc('submit_payment_proof', {
      p_purpose: purpose,
      p_entity_id: entityId,
      p_proof: proof,
    });
    if (error) {
      setPhase('failed');
      setMessage(error.message);
      return;
    }
    if (data === 'approved') {
      finish();
      return;
    }
    if (data === 'invalid') {
      setPhase('failed');
      setMessage('Incorrect: no M-Pesa transaction code found. Check what you pasted, or consult the admin.');
      return;
    }
    setPhase('review');
    flushEmails();
  }

  if (phase === 'paid') {
    return <Notice tone="good" icon={CheckCircle2}>{APPROVED[purpose] || 'Payment automatically approved.'}</Notice>;
  }

  const busy = phase === 'sending';
  const step = phase === 'waiting' || phase === 'slow' ? 1 : -1;

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-700 bg-[#070a18] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">Pay {money(amount)}</p>
        <div role="tablist" aria-label="How to pay" hidden={codeOnly} className="flex rounded-lg border border-slate-700 p-0.5 text-[11px] font-semibold">
          {[['prompt', 'M-Pesa prompt'], ['code', 'Already paid?']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={method === id}
              onClick={() => setMethod(id)}
              className={`rounded-md px-2.5 py-1.5 ${method === id ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {step >= 0 && (
        <ol aria-label="Payment progress" className="grid grid-cols-3 gap-1 text-[10px]">
          {STEPS.map((label, i) => (
            <li key={label} className={`border-t-2 pt-1 ${i <= step ? 'border-emerald-400 text-emerald-200' : 'border-slate-700 text-slate-500'}`}>
              {label}
            </li>
          ))}
        </ol>
      )}

      {phase === 'waiting' && <Notice tone="wait" icon={Loader2} spin>Check your phone and enter your M-Pesa PIN. Keep this open.</Notice>}
      {phase === 'slow' && (
        <Notice tone="wait" icon={Clock3}>
          Still waiting for M-Pesa. Do not pay again.{' '}
          <button type="button" className="font-semibold underline" onClick={() => setPhase('waiting')}>Check again</button>
        </Notice>
      )}
      {phase === 'review' && (
        <Notice tone="bad" icon={XCircle}>
          Incorrect or not yet received: that code does not match a payment we have. Check it, or consult the admin. Your claim has been sent to the admin.
        </Notice>
      )}
      {phase === 'failed' && <Notice tone="bad" icon={XCircle}>{message}</Notice>}

      {method === 'prompt' ? (
        <form onSubmit={sendPrompt} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="M-Pesa number, e.g. 0712345678"
            aria-label="M-Pesa number"
            className={INPUT}
          />
          <button type="submit" disabled={busy || phase === 'waiting'} className={`${PRIMARY} shrink-0`}>
            {busy ? 'Sending...' : phase === 'failed' ? 'Try again' : 'Send prompt'}
          </button>
        </form>
      ) : (
        <form onSubmit={submitProof} className="space-y-2">
          <p className="text-[11px] text-slate-400">
            {PAY_TO ? `Pay ${money(amount)} to ${PAY_TO}, then paste` : 'Paid KYU CONNECT directly? Paste'} the M-Pesa code or the whole SMS.
          </p>
          <textarea
            required
            rows={2}
            minLength={5}
            maxLength={1000}
            value={proof}
            onChange={(event) => setProof(event.target.value)}
            placeholder="e.g. TLM4X9ABCD"
            aria-label="M-Pesa code or confirmation message"
            className={INPUT}
          />
          <button type="submit" disabled={busy || proof.trim().length < 5} className={`${SUCCESS} w-full`}>
            {busy ? 'Checking...' : claimLabel}
          </button>
        </form>
      )}
      {phase === 'review' && (
        <button type="button" onClick={() => onPaidRef.current?.()} className={`${SECONDARY} w-full`}>Done</button>
      )}
    </div>
  );
}
