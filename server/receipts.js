// Records money that reached our own till, so a member who pastes the same code is approved
// automatically. The sender is either Safaricom (Daraja C2B confirmation) or a forwarder app on
// the phone that receives the till SMS. A member can never call this: it needs a secret address.
import { createHash, timingSafeEqual } from 'node:crypto';

const CODE = /^[A-Z0-9]{10}$/;
const RECEIVED = [
  /Ksh\s?([\d,]+(?:\.\d+)?)\s+received from/i,
  /received\s+Ksh\s?([\d,]+(?:\.\d+)?)\s+from/i,
];

export function secretMatches(given, expected) {
  if (!expected || expected.length < 24) return false;
  const digest = (value) => createHash('sha256').update(String(value || '')).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

// Returns { code, amount } for money received, otherwise null.
export function parseReceipt(body, { shortcode = '' } = {}) {
  if (!body || typeof body !== 'object') return null;

  if (body.TransID) {
    if (shortcode && String(body.BusinessShortCode) !== shortcode) return null;
    return valid(String(body.TransID), Number(body.TransAmount));
  }

  // Forwarded SMS: only Safaricom's own sender name, and only money coming in. Our own
  // outgoing payments also carry codes and must never count.
  if (String(body.from || '').trim().toUpperCase() !== 'MPESA') return null;
  const message = String(body.message || '').trim();
  const code = /^([A-Z0-9]{10})\s+Confirmed/i.exec(message)?.[1];
  const amount = RECEIVED.map((pattern) => pattern.exec(message)?.[1]).find(Boolean);
  if (!code || !amount) return null;
  return valid(code, Number(amount.replace(/,/g, '')));
}

function valid(rawCode, rawAmount) {
  const code = rawCode.trim().toUpperCase();
  const amount = Math.floor(rawAmount);
  return CODE.test(code) && Number.isFinite(amount) && amount > 0 ? { code, amount } : null;
}
