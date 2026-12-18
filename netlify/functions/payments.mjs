import { createClient } from '@supabase/supabase-js';
import { createPaylorPaymentsService, PaymentError } from '../../server/paylorPayments.js';

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = class DummyWebSocket {
    constructor() {}
    close() {}
    send() {}
    addEventListener() {}
    removeEventListener() {}
  };
}

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasRealSupabaseUrl =
  typeof supabaseUrl === 'string' &&
  supabaseUrl.startsWith('https://') &&
  !supabaseUrl.includes('YOUR_PROJECT_REF');
const supabaseAdmin =
  hasRealSupabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { WebSocket: globalThis.WebSocket },
      })
    : null;

const paylorPayments = createPaylorPaymentsService({
  supabaseAdmin,
  apiKey: process.env.PAYLOR_API_KEY,
  webhookSecret: process.env.PAYLOR_WEBHOOK_SECRET,
  callbackUrl: process.env.PAYLOR_CALLBACK_URL,
  channelId: process.env.PAYLOR_CHANNEL_ID || undefined,
});

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function getAuthenticatedUser(request) {
  const authorization = request.headers.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
  if (!match || !supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(match[1]);
  if (error || !data?.user) return null;
  return data.user;
}

export default async function handler(request) {
  const { pathname, searchParams } = new URL(request.url);
  try {
    if (pathname === '/api/payments/paylor-callback' && request.method === 'POST') {
      const rawBody = Buffer.from(await request.arrayBuffer());
      const result = await paylorPayments.handleCallback(
        rawBody,
        request.headers.get('x-webhook-signature')
      );
      return jsonResponse(200, result);
    }

    const user = await getAuthenticatedUser(request);
    if (!user) return jsonResponse(401, { error: 'Sign in again before accessing payments.' });

    if (pathname === '/api/payments/start' && request.method === 'POST') {
      let payload;
      try {
        payload = await request.json();
      } catch {
        return jsonResponse(400, { error: 'Request body must be valid JSON.' });
      }
      const payment = await paylorPayments.startPayment(user.id, payload);
      return jsonResponse(201, payment);
    }

    if (pathname === '/api/payments/status' && request.method === 'GET') {
      const payment = await paylorPayments.getStatus(user.id, searchParams.get('reference'));
      return jsonResponse(200, payment);
    }

    return jsonResponse(404, { error: 'Payment endpoint not found.' });
  } catch (error) {
    if (error instanceof PaymentError) {
      return jsonResponse(error.status, { error: error.message });
    }
    console.error('Paylor function request failed:', error?.code || error?.message || 'Unknown error');
    return jsonResponse(503, { error: 'The payment service is temporarily unavailable.' });
  }
}

export const config = {
  path: [
    '/api/payments/start',
    '/api/payments/status',
    '/api/payments/paylor-callback',
  ],
  method: ['GET', 'POST'],
};
