import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { flushEmails } from '../lib/payments';
import Loading from './Loading';
import LoadError from './LoadError';
import { CARD, DANGER, INPUT, PRIMARY, SECONDARY, SUCCESS, money } from '../lib/ui';

const TABS = [
  ['payments', 'Payments to verify'],
  ['escrow', 'In escrow'],
  ['orders', 'Awaiting payment'],
  ['exchanges', 'Contact exchanges'],
  ['exchanged', 'Exchanged'],
  ['refunds', 'Refunds'],
  ['tickets', 'Tickets'],
  ['cases', 'Cases'],
  ['collections', 'Lost items'],
];

const when = (value) => (value ? new Date(value).toLocaleString() : '—');
const lines = (...values) => values.map((value, i) => (
  <span key={i} className={`block break-words ${i ? 'text-slate-400' : 'text-white'}`}>{value || '—'}</span>
));

const COLUMNS = {
  payments: [
    ['Member', (r) => lines(r.member, r.user_code)],
    ['For', (r) => lines(r.purpose.replace(/_/g, ' '), money(r.amount_kes))],
    ['Pasted by member', (r) => lines(r.receipt_code, r.proof_text)],
    ['Sent', (r) => when(r.created_at)],
  ],
  escrow: [
    ['Order', (r) => lines(r.title, `Held ${money(r.total_kes)} · pay seller ${money(r.price_kes)}`)],
    ['Buyer', (r) => lines(r.buyer, r.buyer_phone)],
    ['Seller', (r) => lines(r.seller, r.seller_phone)],
    ['Progress', (r) => lines(
      r.received_at ? 'Buyer confirmed receipt' : r.delivered_at ? 'Seller says delivered' : 'Awaiting delivery',
      `Paid ${when(r.paid_at)}`,
    )],
  ],
  orders: [
    ['Order', (r) => lines(r.title, money(r.total_kes))],
    ['Buyer', (r) => r.buyer],
    ['Seller', (r) => r.seller],
    ['Started', (r) => when(r.created_at)],
  ],
  exchanges: [
    ['Between', (r) => lines(r.requester, `and ${r.target}`)],
    ['Note', (r) => r.intro_message],
    ['Requested', (r) => when(r.created_at)],
  ],
  exchanged: [
    ['Between', (r) => lines(r.requester, `and ${r.target}`)],
    ['Requested', (r) => when(r.created_at)],
    ['Numbers sent', (r) => (r.contacts_sent_at ? when(r.contacts_sent_at) : 'Not sent in Messages')],
  ],
  refunds: [
    ['Member', (r) => lines(r.member, r.payer_phone)],
    ['Payment', (r) => lines(money(r.amount_kes), `${r.purpose.replace(/_/g, ' ')} · ${r.mpesa_receipt || r.reference}`)],
    ['Received', (r) => when(r.created_at)],
  ],
  tickets: [
    ['Member', (r) => lines(r.member, r.category)],
    ['Ticket', (r) => lines(r.subject, r.message)],
    ['Opened', (r) => when(r.created_at)],
  ],
  cases: [
    ['Report', (r) => lines(r.reason, r.details)],
    ['Reporter', (r) => r.reporter],
    ['Reported', (r) => r.reported],
    ['Opened', (r) => when(r.created_at)],
  ],
  collections: [
    ['Item', (r) => lines(r.title, `${r.sector} · ${r.location}`)],
    ['Requested by', (r) => r.member],
    ['Stage', (r) => (r.collection_status === 'requested' ? 'Needs confirmation' : 'Waiting for pickup')],
  ],
};

export default function AdminWorkQueue() {
  const [work, setWork] = useState(null);
  const [tab, setTab] = useState('payments');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const [contacts, setContacts] = useState({});
  const [sms, setSms] = useState('');
  const [smsAmount, setSmsAmount] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_pending_work');
    if (error) setLoadError(error.message || 'Could not load pending work.');
    else {
      setLoadError('');
      setWork(data);
      setUpdatedAt(new Date());
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    setNotice(null);
    await load();
    setRefreshing(false);
  }

  async function run(id, name, args, done, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(id);
    setNotice(null);
    const { data, error } = await supabase.rpc(name, args);
    setBusy('');
    if (error) {
      setNotice({ error: true, text: error.message });
      return;
    }
    setNotice({ text: typeof done === 'function' ? done(data) : done });
    flushEmails();
    await load();
  }

  async function recordSms(event) {
    event.preventDefault();
    await run(
      'sms',
      'admin_record_mpesa_receipt',
      { p_message: sms, p_amount_kes: smsAmount ? Number(smsAmount) : null },
      (result) => `${result.code} (${money(result.amount_kes)}) recorded${result.matched ? ' and a waiting payment was approved.' : '. It is approved automatically when the member pastes the same code.'}`,
    );
    setSms('');
    setSmsAmount('');
  }

  async function showContacts(row) {
    const { data, error } = await supabase.rpc('admin_get_contact_exchange_details', { p_request_id: row.id });
    if (error) setNotice({ error: true, text: error.message });
    else setContacts((current) => ({ ...current, [row.id]: data?.[0] }));
  }

  function actions(row) {
    const disabled = busy === row.id;
    const button = (label, style, onClick) => (
      <button type="button" disabled={disabled} onClick={onClick} className={style}>{label}</button>
    );
    switch (tab) {
      case 'payments':
        return (
          <>
            {button('Approve', SUCCESS, () => run(row.id, 'admin_review_payment_proof', { p_proof_id: row.id, p_approve: true }, 'Payment approved.', `Approve ${money(row.amount_kes)}? Only do this after seeing the money in M-Pesa.`))}
            {button('Reject', DANGER, () => run(row.id, 'admin_review_payment_proof', { p_proof_id: row.id, p_approve: false }, 'Payment rejected.'))}
          </>
        );
      case 'escrow':
        return (
          <>
            {button('Complete', SUCCESS, () => run(row.id, 'admin_close_order', { p_order_id: row.id, p_outcome: 'completed' }, 'Order completed.', `Have you sent the seller ${money(row.price_kes)}? This marks the order complete.`))}
            {button('Cancel & refund', DANGER, () => run(row.id, 'admin_close_order', { p_order_id: row.id, p_outcome: 'cancelled' }, 'Order cancelled.', `Have you returned ${money(row.total_kes)} to the buyer? This cancels the order.`))}
          </>
        );
      case 'orders':
        return button('Cancel', DANGER, () => run(row.id, 'admin_close_order', { p_order_id: row.id, p_outcome: 'cancelled' }, 'Order cancelled.', 'Cancel this unpaid order?'));
      case 'exchanges':
        return (
          <>
            {button('View numbers', SECONDARY, () => showContacts(row))}
            {button('Mark exchanged', SUCCESS, () => run(row.id, 'admin_update_intro_request', { p_request_id: row.id, p_status: 'approved' }, 'Numbers sent to both members in Messages.', `Have ${row.requester} and ${row.target} both agreed? Each gets the other’s phone number in Messages.`))}
            {button('Decline', DANGER, () => run(row.id, 'admin_update_intro_request', { p_request_id: row.id, p_status: 'declined' }, 'Exchange declined. Refund the member.', 'Decline this exchange? You will need to refund the member.'))}
          </>
        );
      case 'exchanged':
        return row.contacts_sent_at
          ? <span className="text-emerald-300">Sent</span>
          : button('Send numbers', SUCCESS, () => run(row.id, 'admin_send_exchange_contacts', { p_request_id: row.id }, 'Numbers sent to both members in Messages.', `Send ${row.requester} and ${row.target} each other's phone number in Messages?`));
      case 'refunds':
        return button('Mark handled', SUCCESS, () => run(row.id, 'admin_resolve', { p_kind: 'refunds', p_id: row.id }, 'Marked handled.', 'Have you refunded or sorted out this payment?'));
      case 'tickets':
      case 'cases':
        return button('Mark complete', SUCCESS, () => run(row.id, 'admin_resolve', { p_kind: tab, p_id: row.id }, 'Marked complete.'));
      default:
        return row.collection_status === 'requested'
          ? button('Confirm with member', SUCCESS, () => run(row.id, 'admin_update_lost_found_collection', { p_item_id: row.id, p_status: 'admin_confirmed' }, 'Confirmed.'))
          : button('Mark collected', SUCCESS, () => run(row.id, 'admin_update_lost_found_collection', { p_item_id: row.id, p_status: 'collected' }, 'Marked collected.'));
    }
  }

  const rows = work?.[tab] || [];
  const columns = COLUMNS[tab];

  return (
    <section aria-label="Pending work" className={`${CARD} space-y-3 p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">Pending work</h2>
        <div className="flex items-center gap-2">
          {updatedAt && <span role="status" className="text-[11px] text-slate-400">Updated {updatedAt.toLocaleTimeString()}</span>}
          <button type="button" onClick={refresh} disabled={refreshing} className={SECONDARY}>
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      <div role="tablist" aria-label="Queues" className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-semibold ${tab === id ? 'bg-indigo-600 text-white' : 'border border-slate-700 text-slate-300'}`}
          >
            {label} <span className={work?.[id]?.length ? 'text-amber-300' : 'text-slate-500'}>{work?.[id]?.length ?? 0}</span>
          </button>
        ))}
      </div>

      <LoadError message={loadError} onRetry={load} />
      {notice && (
        <p role={notice.error ? 'alert' : 'status'} className={`rounded-xl border p-3 text-xs ${notice.error ? 'border-rose-500/40 text-rose-200' : 'border-emerald-500/40 text-emerald-200'}`}>
          {notice.text}
        </p>
      )}

      {tab === 'payments' && (
        <form onSubmit={recordSms} className="space-y-2 rounded-xl border border-slate-700 p-3">
          <p className="text-xs text-slate-300">
            Received money on M-Pesa? Paste that SMS here. A member who pastes the same code is approved automatically.
          </p>
          <textarea required rows={2} value={sms} onChange={(event) => setSms(event.target.value)} aria-label="M-Pesa message you received" placeholder="TLM4X9ABCD Confirmed. You have received Ksh110.00 from..." className={INPUT} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <input type="number" min="1" value={smsAmount} onChange={(event) => setSmsAmount(event.target.value)} aria-label="Amount received, if it is not in the message" placeholder="Amount (only if not in the SMS)" className={INPUT} />
            <button type="submit" disabled={busy === 'sms'} className={`${PRIMARY} shrink-0`}>Record payment</button>
          </div>
        </form>
      )}

      {!work && !loadError ? (
        <Loading label="Loading pending work" />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">Nothing pending here.</p>
      ) : (
        <table className="w-full text-left text-xs">
          <thead className="hidden text-slate-400 md:table-header-group">
            <tr>
              {columns.map(([label]) => <th key={label} className="px-2 py-2 font-medium">{label}</th>)}
              <th className="px-2 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              // On phones each row stacks into a card so nothing scrolls sideways.
              <tr key={row.id} className="block border-t border-slate-800 py-2 align-top md:table-row md:py-0">
                {columns.map(([label, render]) => (
                  <td key={label} className="block px-2 py-1 text-slate-300 md:table-cell md:py-2">
                    <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-slate-500 md:hidden">{label}</span>
                    {render(row)}
                  </td>
                ))}
                <td className="block px-2 py-1 md:table-cell md:py-2">
                  <div className="flex flex-wrap gap-1.5">{actions(row)}</div>
                  {tab === 'exchanges' && contacts[row.id] && (
                    <p className="mt-2 rounded-lg border border-indigo-500/30 p-2 text-indigo-100">
                      {contacts[row.id].requester_name}: {contacts[row.id].requester_phone || 'no saved number'}<br />
                      {contacts[row.id].target_name}: {contacts[row.id].target_phone || 'no saved number'}
                    </p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
