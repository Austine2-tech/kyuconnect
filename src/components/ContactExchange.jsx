import { useCallback, useEffect, useState } from 'react';
import { HeartHandshake } from 'lucide-react';
import { supabase } from '../lib/supabase';
import PayBox from './PayBox';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';
import { CARD, INPUT, PRIMARY, SECONDARY } from '../lib/ui';
import { flushEmails } from '../lib/payments';
import { useFees } from '../lib/fees';

// One row per partner: a paid request wins over an unpaid one, then the newest.
const RANK = { under_review: 3, pending_payment: 2, approved: 1, declined: 0 };
function onePerPartner(rows) {
  const best = new Map();
  for (const row of rows) {
    const current = best.get(row.target_label);
    if (!current || RANK[row.status] > RANK[current.status]) best.set(row.target_label, row);
  }
  return [...best.values()];
}

const STATUS = {
  pending_payment: 'Waiting for payment',
  under_review: 'Payment approved. You are on the waiting list; the admin will exchange your contacts.',
  approved: 'Done. The admin has completed your contact exchange.',
  declined: 'Declined. Contact Support about your payment.',
};

// Paid, admin-handled swap of phone numbers between two Umalaya partners.
export default function ContactExchange({ partnerCode = '' }) {
  const fees = useFees();
  const [requests, setRequests] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState('');
  const [reminded, setReminded] = useState('');

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.rpc('get_my_introduction_requests');
    if (loadError) setError(loadError.message || 'Could not load your requests.');
    else setRequests(onePerPartner((data || []).filter((request) => request.is_requester)));
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  async function request(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const validation = await validateUserText(supabase, 'introduction', note.trim());
      if (!validation.allowed) {
        setError(CONTACT_SHARING_NOTICE);
        return;
      }
      const { error: requestError } = await supabase.rpc('request_umalaya_introduction', {
        p_umalaya_id: partnerCode,
        p_intro_message: note.trim(),
      });
      if (requestError) throw requestError;
      setNote('');
      await load();
    } catch (requestError) {
      setError(requestError.message || 'Could not send this request.');
    } finally {
      setBusy(false);
    }
  }

  async function remind(id) {
    const { data, error: remindError } = await supabase.rpc('remind_admin', { p_request_id: id });
    if (remindError) setError(remindError.message);
    else {
      setReminded(data ? 'The admin has been reminded.' : 'The admin was already reminded in the last 6 hours.');
      flushEmails();
    }
  }

  const unpaid = requests.filter((r) => r.status === 'pending_payment');
  const others = requests.filter((r) => r.status !== 'pending_payment');
  // Start on the partner whose chat is open.
  const selected = unpaid.find((r) => r.id === chosen)
    || unpaid.find((r) => r.target_label === partnerCode)
    || (unpaid.length === 1 ? unpaid[0] : null);

  const open = requests.some((r) => r.target_label === partnerCode && ['pending_payment', 'under_review'].includes(r.status));

  if (!partnerCode && !requests.length) return null;

  return (
    <section aria-label="Contact exchange" className={`${CARD} space-y-3 border-amber-500/30 p-3`}>
      <div className="flex items-center gap-2 text-amber-100">
        <HeartHandshake className="h-4 w-4" />
        <h3 className="text-sm font-semibold">Contact exchange · KES {fees.contact_kes}</h3>
      </div>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}

      {partnerCode && !open && (
        <form onSubmit={request} className="space-y-2">
          <p className="text-xs text-slate-300">Both agreed to meet? Pay, and the admin swaps your numbers privately.</p>
          <input required minLength={2} maxLength={280} value={note} onChange={(event) => setNote(event.target.value)} aria-label="Note to the admin" placeholder="Short note, without contact details" className={INPUT} />
          <button type="submit" disabled={busy} className={`${PRIMARY} w-full`}>{busy ? 'Sending...' : 'Request contact exchange'}</button>
        </form>
      )}

      {unpaid.length > 0 && (
        <div className="space-y-2 border-t border-slate-800 pt-2 text-xs">
          <label className="block text-slate-300">
            Choose the Umalaya ID to pay for
            <select value={selected?.id || ''} onChange={(event) => setChosen(event.target.value)} className={`${INPUT} mt-1`}>
              <option value="" disabled>Select an ID</option>
              {unpaid.map((item) => <option key={item.id} value={item.id}>{item.target_label || 'Your partner'}</option>)}
            </select>
          </label>
          {selected && (
            <PayBox key={selected.id} purpose="contact_exchange" entityId={selected.id} amount={selected.amount_kes} claimLabel="Mark as paid and notify admin" onPaid={load} />
          )}
        </div>
      )}

      {others.map((item) => (
        <article key={item.id} className="space-y-2 border-t border-slate-800 pt-2 text-xs">
          <p className="text-white">With {item.target_label || 'your partner'}</p>
          <p className={item.status === 'under_review' ? 'text-emerald-300' : 'text-slate-300'}>{STATUS[item.status] || item.status}</p>
          {item.status === 'under_review' && (
            <button type="button" onClick={() => remind(item.id)} className={SECONDARY}>Remind admin</button>
          )}
        </article>
      ))}
      {reminded && <p role="status" className="text-xs text-slate-300">{reminded}</p>}
    </section>
  );
}
