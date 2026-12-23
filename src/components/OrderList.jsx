import { useState } from 'react';
import PayBox from './PayBox';
import { supabase } from '../lib/supabase';
import { flushEmails } from '../lib/payments';
import { CARD, DANGER, SECONDARY, SUCCESS, money } from '../lib/ui';

const STATUS = {
  awaiting_payment: ['Waiting for payment', 'text-amber-200 border-amber-500/40'],
  paid: ['Paid to admin', 'text-sky-200 border-sky-500/40'],
  completed: ['Complete', 'text-emerald-200 border-emerald-500/40'],
  cancelled: ['Cancelled', 'text-slate-400 border-slate-600'],
};

// The signed-in member's escrow orders, as buyer or seller.
export default function OrderList({ orders, userId, onChange, onError }) {
  const [busy, setBusy] = useState('');
  if (!orders.length) return null;

  async function act(order, action) {
    setBusy(order.id);
    const { error } = await supabase.rpc('update_my_order', { p_order_id: order.id, p_action: action });
    setBusy('');
    if (error) onError(error.message);
    else flushEmails();
    onChange();
  }

  return (
    <section aria-label="Your escrow orders" className={`${CARD} space-y-3 p-4`}>
      <h3 className="text-sm font-bold text-white">Your escrow orders</h3>
      {orders.map((order) => {
        const buying = order.buyer_id === userId;
        const expired = order.status === 'cancelled' && !order.closed_by;
        const [label, tone] = expired ? ['Reservation expired', STATUS.cancelled[1]] : STATUS[order.status];
        return (
          <article key={order.id} className="space-y-2 border-t border-slate-800 pt-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words font-semibold text-white">
                {buying ? 'Buying' : 'Selling'}: {order.title}
                <span className="block font-normal text-slate-400">
                  {buying ? `You pay ${money(order.total_kes)} (includes ${money(order.fee_kes)} escrow fee)` : `You receive ${money(order.price_kes)}`}
                </span>
              </p>
              <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${tone}`}>{label}</span>
            </div>
            {buying && order.status === 'awaiting_payment' && (
              <>
                <PayBox purpose="order" entityId={order.id} amount={order.total_kes} claimLabel="Mark paid to admin" onPaid={onChange} />
                <button type="button" disabled={busy === order.id} onClick={() => act(order, 'cancel')} className={DANGER}>Cancel order</button>
              </>
            )}
            {buying && expired && (
              <>
                <p className="text-amber-200">Already sent the money? Paste your M-Pesa code so the admin can apply or refund it.</p>
                <PayBox purpose="order" entityId={order.id} amount={order.total_kes} claimLabel="I have paid" codeOnly onPaid={onChange} />
              </>
            )}
            {!buying && order.status === 'paid' && (
              <>
                <p className="text-sky-200">The buyer has paid the admin. Deliver now; you are paid once delivery is confirmed.</p>
                <button type="button" disabled={busy === order.id || Boolean(order.delivered_at)} onClick={() => act(order, 'delivered')} className={SECONDARY}>
                  {order.delivered_at ? 'Marked delivered' : 'I have delivered'}
                </button>
              </>
            )}
            {buying && order.status === 'paid' && (
              <>
                <p className="text-slate-300">The admin is holding your money. Confirm only after you have it. No delivery? Open a Support ticket for a refund.</p>
                <button type="button" disabled={busy === order.id || Boolean(order.received_at)} onClick={() => act(order, 'received')} className={SUCCESS}>
                  {order.received_at ? 'Receipt confirmed' : 'I have received it'}
                </button>
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
