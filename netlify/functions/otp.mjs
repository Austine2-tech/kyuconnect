import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';
import { createOtpService } from '../../server/otpService.js';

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

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: Number(process.env.SMTP_PORT || 587),
  secure: String(process.env.SMTP_SECURE || 'false') === 'true',
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const otpService = createOtpService({
  supabaseAdmin,
  transporter,
  otpSecret: process.env.OTP_SECRET,
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES || 10),
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  smtpFrom: process.env.SMTP_FROM,
});

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export default async function handler(request) {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' });
  }

  const { pathname } = new URL(request.url);
  const action = pathname === '/api/send-otp'
    ? otpService.sendOtp
    : pathname === '/api/verify-otp'
      ? otpService.verifyOtp
      : null;
  if (!action) return jsonResponse(404, { error: 'OTP endpoint not found.' });

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: 'Request body must be valid JSON.' });
  }

  const { statusCode, body } = await action(payload);
  return jsonResponse(statusCode, body);
}

export const config = {
  path: ['/api/send-otp', '/api/verify-otp'],
  method: ['POST'],
};
