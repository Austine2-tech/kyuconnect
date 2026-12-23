// Open and finished orders, plus reservations that timed out in the last day (a late payer can still claim).
export function isShownOrder(order) {
  if (order.status !== 'cancelled') return true;
  return !order.closed_by && Date.now() - new Date(order.closed_at || order.created_at).getTime() < 86400000;
}
