import { supabase } from './supabase';

const configuredApiUrl = String(import.meta.env.VITE_OTP_API_URL || '').trim();
const API_BASE = import.meta.env.DEV
  ? (configuredApiUrl || 'http://localhost:4000').replace(/\/+$/, '')
  : '';

async function getAccessToken() {
  if (!supabase) throw new Error('Payments are unavailable because Supabase is not configured.');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again before making a payment.');
  return token;
}

async function paymentRequest(path, options = {}) {
  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The payment service returned an invalid response.');
  }
  if (!response.ok) {
    throw new Error(result?.error || 'The payment request could not be completed.');
  }
  return result;
}

export function startPaylorPayment({ purpose, entityId, phone }) {
  return paymentRequest('/api/payments/start', {
    method: 'POST',
    body: JSON.stringify({ purpose, entityId, phone }),
  });
}

export function getPaylorPaymentStatus(reference) {
  return paymentRequest(`/api/payments/status?reference=${encodeURIComponent(reference)}`);
}

// Ask the server to deliver queued notification emails. Failures are not the member's problem.
export async function flushEmails() {
  try {
    await paymentRequest('/api/emails/flush', { method: 'POST' });
  } catch {
    // The email stays queued and is sent on a later call.
  }
}
