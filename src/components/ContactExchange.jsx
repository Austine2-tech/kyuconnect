import { useCallback, useEffect, useState } from 'react';
import { HeartHandshake } from 'lucide-react';
import { supabase } from '../lib/supabase';
import PayBox from './PayBox';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';
import { CARD, INPUT, PRIMARY } from '../lib/ui';

const STATUS = {
  pending_payment: 'Waiting for payment',
  under_review: 'Paid. Please wait patiently for the admin to exchange your contacts.',
  approved: 'Done. The admin has completed your contact exchange.',
  declined: 'Declined. Contact Support about your payment.',
};

// Paid, admin-handled swap of phone numbers between two Umalaya partners.
export default function ContactExchange({ partnerCode = '' }) {
  const [requests, setRequests] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.rpc('get_my_introduction_requests');
    if (loadError) setError(loadError.message || 'Could not load your requests.');
    else setRequests((data || []).filter((request) => request.is_requester));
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

  const open = requests.some((r) => r.target_label === partnerCode && ['pending_payment', 'under_review'].includes(r.status));

  if (!partnerCode && !requests.length) return null;

  return (
    <section aria-label="Contact exchange" className={`${CARD} space-y-3 border-amber-500/30 p-3`}>
      <div className="flex items-center gap-2 text-amber-100">
        <HeartHandshake className="h-4 w-4" />
        <h3 className="text-sm font-semibold">Contact exchange · KES 100</h3>
      </div>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}

      {partnerCode && !open && (
        <form onSubmit={request} className="space-y-2">
          <p className="text-xs text-slate-300">Both agreed to meet? Pay, and the admin swaps your numbers privately.</p>
          <input required minLength={2} maxLength={280} value={note} onChange={(event) => setNote(event.target.value)} aria-label="Note to the admin" placeholder="Short note, without contact details" className={INPUT} />
          <button type="submit" disabled={busy} className={`${PRIMARY} w-full`}>{busy ? 'Sending...' : 'Request contact exchange'}</button>
        </form>
      )}

      {requests.map((item) => (
        <article key={item.id} className="space-y-2 border-t border-slate-800 pt-2 text-xs">
          <p className="text-white">With {item.target_label || 'your partner'}</p>
          <p className="text-slate-300">{STATUS[item.status] || item.status}</p>
          {item.status === 'pending_payment' && (
            <PayBox purpose="contact_exchange" entityId={item.id} amount={item.amount_kes} claimLabel="Mark as paid and notify admin" onPaid={load} />
          )}
        </article>
      ))}
    </section>
  );
}
