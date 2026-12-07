import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import path from 'node:path';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: path.resolve(import.meta.dirname, '.env') });

// Node.js 20 compatibility for @supabase/supabase-js client initialization
if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = class DummyWebSocket {
    constructor() {}
    close() {}
    send() {}
    addEventListener() {}
    removeEventListener() {}
  };
}

const app = express();
const PORT = Number(process.env.PORT || 4000);
const OTP_TTL_MINUTES = Number(process.env.OTP_TTL_MINUTES || 10);
const OTP_SECRET = process.env.OTP_SECRET || 'change-me-in-env';

const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
  })
);
app.use(express.json());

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
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

function isValidEmail(email = '') {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function getErrorMessage(error, fallback) {
  const message = typeof error?.message === 'string' ? error.message.trim() : '';
  if (message && message !== '{}') return message;

  if (typeof error?.code === 'string' && error.code.trim()) {
    return `${fallback} [Supabase error: ${error.code.trim()}]`;
  }
  if (Number.isInteger(error?.status)) {
    return `${fallback} [Supabase status: ${error.status}]`;
  }
  return fallback;
}

function redactEmail(value) {
  return String(value || '').replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    '[redacted-email]'
  );
}

function sanitizeErrorForLog(value, key = '', seen = new WeakSet()) {
  if (/password|token|secret|authorization|api[_-]?key|otp|verification[_-]?code|email|date[_-]?of[_-]?birth|full[_-]?name/i.test(key)) {
    return '[REDACTED]';
  }
  if (typeof value === 'string') {
    if (key.toLowerCase() === 'code' && /^\d{6}$/.test(value)) return '[REDACTED]';
    return redactEmail(value);
  }
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeErrorForLog(item, key, seen));
  }

  const keys = new Set([
    ...Object.getOwnPropertyNames(value),
    'cause',
    'originalError',
    'status',
    'code',
    'message',
    'details',
    'hint',
  ]);
  const sanitized = {};
  for (const property of keys) {
    if (!(property in value)) continue;
    try {
      sanitized[property] = sanitizeErrorForLog(value[property], property, seen);
    } catch {
      sanitized[property] = '[Unavailable]';
    }
  }
  return sanitized;
}

function isLocalDiagnosticRequest(req) {
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  return (
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && localHosts.has(req.hostname?.toLowerCase()))
  );
}

function getOperationalErrorMessage(req, error, fallback) {
  if (!isLocalDiagnosticRequest(req)) return getErrorMessage(error, fallback);
  return `${fallback} Local diagnostic: ${JSON.stringify(sanitizeErrorForLog(error))}`;
}

function hashOtp(email, purpose, code) {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${email.toLowerCase()}:${purpose}:${code}`)
    .digest('hex');
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

async function findAuthUserByEmail(normalizedEmail) {
  let page = 1;
  const perPage = 200;
  while (page <= 25) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const users = data?.users || [];
    const match = users.find((u) => (u.email || '').toLowerCase() === normalizedEmail);
    if (match) return match;
    if (users.length < perPage) break;
    page += 1;
  }
  return null;
}

async function ensureProfileForAuthUser(authUser, normalizedEmail, fullName) {
  const profile = {
    id: authUser.id,
    kyu_email: normalizedEmail,
    full_name:
      fullName ||
      authUser.user_metadata?.full_name ||
      normalizedEmail.split('@')[0],
    is_kyu_verified:
      normalizedEmail.endsWith('@kyu.ac.ke') ||
      normalizedEmail.endsWith('@students.kyu.ac.ke'),
  };

  const { error: upsertError } = await supabaseAdmin
    .from('profiles')
    .upsert(profile, { onConflict: 'id', ignoreDuplicates: true });
  if (upsertError) throw upsertError;

  const { data: savedProfile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('id', authUser.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!savedProfile) throw new Error('The member profile could not be confirmed after account creation.');
}

async function consumeOtpRecord(otpId) {
  const { error } = await supabaseAdmin
    .from('email_otps')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', otpId);
  if (error) throw error;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabaseConfigured: Boolean(supabaseAdmin),
    smtpConfigured: Boolean(
      process.env.SMTP_USER &&
        !process.env.SMTP_USER.includes('your_sender_email') &&
        process.env.SMTP_PASS
    ),
  });
});

app.post('/api/send-otp', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ error: 'Server Supabase credentials are not configured.' });
    }
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return res.status(500).json({ error: 'Server SMTP credentials are not configured.' });
    }

    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const purpose = req.body?.purpose === 'recovery' ? 'recovery' : 'signup';

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const { data: recentRows, error: recentErr } = await supabaseAdmin
      .from('email_otps')
      .select('id, created_at')
      .eq('email', normalizedEmail)
      .eq('purpose', purpose)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1);

    if (recentErr) {
      return res.status(500).json({ error: recentErr.message });
    }

    if (recentRows?.length) {
      const ageMs = Date.now() - new Date(recentRows[0].created_at).getTime();
      if (ageMs < 45_000) {
        const waitSec = Math.ceil((45_000 - ageMs) / 1000);
        return res
          .status(429)
          .json({ error: `Please wait ${waitSec}s before requesting another code.` });
      }
    }

    const existingUser = await findAuthUserByEmail(normalizedEmail);
    if (purpose === 'signup' && existingUser) {
      return res.status(409).json({
        error: 'An account with this email already exists. Switch to Member Login instead.',
      });
    }
    if (purpose === 'recovery' && !existingUser) {
      return res.status(404).json({
        error: 'No KYU CONNECT account was found with that email address.',
      });
    }

    const code = generateSixDigitOtp();
    const codeHash = hashOtp(normalizedEmail, purpose, code);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString();

    const { data: otpRecord, error: insertErr } = await supabaseAdmin
      .from('email_otps')
      .insert({
        email: normalizedEmail,
        purpose,
        code_hash: codeHash,
        expires_at: expiresAt,
      })
      .select('id')
      .single();

    if (insertErr) {
      return res.status(500).json({ error: insertErr.message });
    }
    if (!otpRecord?.id) {
      return res.status(500).json({ error: 'Could not track the verification code. Please try again.' });
    }

    console.info('OTP issued:', { requestId: otpRecord.id, purpose });

    const subject =
      purpose === 'recovery'
        ? 'KYU CONNECT Password Reset Code'
        : 'Your KYU CONNECT Verification Code';

    const mailInfo = await transporter.sendMail({
      from: process.env.SMTP_FROM || `"KYU CONNECT" <${process.env.SMTP_USER}>`,
      to: normalizedEmail,
      subject,
      text: `Your KYU CONNECT 6-digit code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 460px; margin: 0 auto; padding: 24px; background: #0d1126; color: #f8fafc; border-radius: 12px;">
          <h2 style="margin: 0 0 12px; color: #e879f9;">KYU CONNECT</h2>
          <p style="margin: 0 0 16px; color: #cbd5e1; font-size: 14px;">
            ${
              purpose === 'recovery'
                ? 'Use the 6-digit code below to reset your password:'
                : 'Use the 6-digit code below to verify your email address and activate your account:'
            }
          </p>
          <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 14px 18px; background: #070a18; border: 1px solid #6b21a8; border-radius: 8px; text-align: center; color: #ffffff;">
            ${code}
          </div>
          <p style="margin: 16px 0 0; color: #94a3b8; font-size: 12px;">
            This code expires in ${OTP_TTL_MINUTES} minutes. If you did not request this email, you can safely ignore it.
          </p>
        </div>
      `,
    });

    if (!mailInfo.accepted?.length) {
      throw new Error('The SMTP server did not accept the recipient address.');
    }

    return res.json({
      ok: true,
      message: `The email provider accepted the message for ${normalizedEmail}. Check spam, junk, promotions, and mailbox filters; final inbox delivery is controlled by the recipient provider.`,
      requestId: otpRecord.id,
    });
  } catch (err) {
    console.error('send-otp error:', err);
    return res.status(500).json({
      error: err?.message || 'Failed to send verification email via SMTP.',
    });
  }
});

app.post('/api/verify-otp', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ error: 'Server Supabase credentials are not configured.' });
    }

    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const purpose = req.body?.purpose === 'recovery' ? 'recovery' : 'signup';
    const code = String(req.body?.code || '').trim();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim();
    const otpRequestId = String(req.body?.otpRequestId || '').trim();

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ error: 'Invalid email address.' });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the 6-digit verification code.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (!otpRequestId) {
      return res.status(400).json({ error: 'Request a fresh verification code before submitting it.' });
    }

    const { data: rows, error: fetchErr } = await supabaseAdmin
      .from('email_otps')
      .select('*')
      .eq('id', otpRequestId)
      .eq('email', normalizedEmail)
      .eq('purpose', purpose)
      .is('consumed_at', null)
      .limit(1);

    if (fetchErr) {
      return res.status(500).json({ error: fetchErr.message });
    }
    const otpRecord = rows?.[0];
    if (!otpRecord) {
      return res.status(400).json({ error: 'No active OTP found. Request a new code.' });
    }

    if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
      await supabaseAdmin
        .from('email_otps')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', otpRecord.id);
      return res.status(400).json({ error: 'This OTP has expired. Request a new code.' });
    }

    if (otpRecord.attempts >= otpRecord.max_attempts) {
      return res.status(429).json({ error: 'Too many failed attempts. Request a new code.' });
    }

    const expectedHash = hashOtp(normalizedEmail, purpose, code);
    if (expectedHash !== otpRecord.code_hash) {
      console.warn('OTP verification mismatch:', {
        requestId: otpRecord.id,
        purpose,
        codeLength: code.length,
      });
      await supabaseAdmin
        .from('email_otps')
        .update({ attempts: otpRecord.attempts + 1 })
        .eq('id', otpRecord.id);
      return res.status(400).json({ error: 'Incorrect 6-digit code. Please try again.' });
    }

    if (purpose === 'signup') {
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName || normalizedEmail.split('@')[0],
          email: normalizedEmail,
        },
      });

      let authUser = created?.user;
      if (createErr) {
        console.error('Supabase createUser failed:', JSON.stringify({
          error: sanitizeErrorForLog(createErr),
          signupMetadata: {
            hasFullName: Boolean(fullName),
          },
        }, null, 2));

        const existingUser = await findAuthUserByEmail(normalizedEmail);
        if (!existingUser) {
          const status =
            Number.isInteger(createErr.status) && createErr.status >= 400
              ? createErr.status
              : 400;
          return res.status(status).json({
            error: getOperationalErrorMessage(
              req,
              createErr,
              'Could not create the account. Check the information and try again.'
            ),
          });
        }
        authUser = existingUser;
      }

      if (!authUser?.id) {
        const error = new Error('Supabase returned no user after account creation.');
        console.error('Supabase createUser returned no user:', JSON.stringify(
          sanitizeErrorForLog(error),
          null,
          2
        ));
        return res.status(500).json({
          error: getOperationalErrorMessage(
            req,
            error,
            'Supabase did not return a user after account creation.'
          ),
        });
      }

      try {
        await ensureProfileForAuthUser(authUser, normalizedEmail, fullName);
      } catch (profileError) {
        console.error('Profile ensure failed:', JSON.stringify(
          sanitizeErrorForLog(profileError),
          null,
          2
        ));
        return res.status(500).json({
          error: getOperationalErrorMessage(
            req,
            profileError,
            'The account exists, but its member profile could not be completed.'
          ),
        });
      }

      try {
        await consumeOtpRecord(otpRecord.id);
      } catch (consumeError) {
        console.error('OTP consumption failed after signup:', JSON.stringify(
          sanitizeErrorForLog(consumeError),
          null,
          2
        ));
        return res.status(500).json({
          error: getOperationalErrorMessage(
            req,
            consumeError,
            'The account was created, but the verification code could not be marked as used.'
          ),
        });
      }

      return res.json({
        ok: true,
        userId: authUser.id,
        message: 'Email verified and account created!',
      });
    }

    const existingUser = await findAuthUserByEmail(normalizedEmail);
    if (!existingUser) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    await consumeOtpRecord(otpRecord.id);

    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
      password,
    });

    if (updateErr) {
      return res.status(400).json({ error: updateErr.message });
    }

    return res.json({
      ok: true,
      message: 'Password reset successful!',
    });
  } catch (err) {
    console.error('verify-otp error:', err);
    return res.status(500).json({
      error: err?.message || 'Failed to verify OTP.',
    });
  }
});

app.listen(PORT, () => {
  console.log(`KYU CONNECT Nodemailer OTP server running on http://localhost:${PORT}`);
  transporter
    .verify()
    .then(() => console.log('SMTP authentication succeeded'))
    .catch((error) => console.error('SMTP authentication failed:', error.message));
});
