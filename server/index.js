import express from 'express';
import cors from 'cors';
import path from 'node:path';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { createPaylorPaymentsService, PaymentError } from './paylorPayments.js';
import { createOtpService } from './otpService.js';
import { createEmailFlusher } from './mailer.js';
import { parseReceipt, secretMatches } from './receipts.js';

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
// Never fall back to a known secret in production.
const OTP_SECRET = process.env.OTP_SECRET
  || (process.env.NODE_ENV === 'production' || process.env.VERCEL ? '' : 'local-development-only');
const UMALAYA_MEDIA_BUCKET = 'umalaya-chat-media';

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
app.use(express.json({
  limit: '7.5mb',
  verify(req, _res, buffer) {
    req.rawBody = Buffer.from(buffer);
  },
}));

// Vercel values are often pasted with quotes/spaces or a trailing slash; clean them up.
function cleanEnv(value) {
  return String(value ?? '').trim().replace(/^['"]|['"]$/g, '').trim();
}
// SUPABASE_URL is preferred; fall back to the browser variable so one URL works for both.
const supabaseUrl = cleanEnv(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)
  .replace(/\/+$/, '')
  .replace(/\/rest\/v1$/, '');
const supabaseServiceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);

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
  otpSecret: OTP_SECRET,
  otpTtlMinutes: OTP_TTL_MINUTES,
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  smtpFrom: process.env.SMTP_FROM,
});

const flushEmails = createEmailFlusher({
  supabaseAdmin,
  transporter,
  from: process.env.SMTP_FROM || (process.env.SMTP_USER ? `"KYU CONNECT" <${process.env.SMTP_USER}>` : ''),
});

function getBearerToken(req) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
  return match?.[1] || null;
}

async function getAuthenticatedUser(req) {
  const token = getBearerToken(req);
  if (!token || !supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

function isLocalDiagnosticRequest(req) {
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  return (
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && localHosts.has(req.hostname?.toLowerCase()))
  );
}

// ImageKit: the browser uploads images straight to ImageKit using a short-lived signature from here.
// The private key never leaves the server.
const imagekitPrivateKey = cleanEnv(process.env.IMAGEKIT_PRIVATE_KEY || process.env.IMAGE_PRIVATE_KEY);
const imagekitPublicKey = cleanEnv(process.env.IMAGEKIT_PUBLIC_KEY || process.env.VITE_IMAGEKIT_PUBLIC_KEY);
const imagekitUrlEndpoint = cleanEnv(process.env.IMAGEKIT_URL_ENDPOINT || process.env.VITE_IMAGEKIT_URL_ENDPOINT || 'https://ik.imagekit.io/gaza1').replace(/\/+$/, '');

app.get('/api/imagekit/auth', async (req, res) => {
  if (!imagekitPrivateKey || !imagekitPublicKey) {
    return res.status(503).json({ error: 'ImageKit is not configured.' });
  }
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Authentication is not configured.' });
  }
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const { data, error } = bearer ? await supabaseAdmin.auth.getUser(bearer) : { data: null, error: true };
  if (error || !data?.user) {
    return res.status(401).json({ error: 'Sign in to upload images.' });
  }
  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 600;
  const signature = crypto.createHmac('sha1', imagekitPrivateKey).update(token + expire).digest('hex');
  res.set('Cache-Control', 'no-store');
  return res.json({ token, expire, signature, publicKey: imagekitPublicKey, urlEndpoint: imagekitUrlEndpoint, userId: data.user.id });
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabaseConfigured: Boolean(supabaseAdmin),
    // Which Vercel variable is missing (names only, never values).
    supabaseUrlSet: hasRealSupabaseUrl,
    supabaseServiceKeySet: Boolean(supabaseServiceKey),
    paylorConfigured: Boolean(
      process.env.PAYLOR_API_KEY &&
      process.env.PAYLOR_WEBHOOK_SECRET &&
      process.env.PAYLOR_CALLBACK_URL
    ),
    imagekitConfigured: Boolean(imagekitPrivateKey && imagekitPublicKey),
    otpSecretSet: Boolean(OTP_SECRET),
    smtpConfigured: Boolean(
      process.env.SMTP_USER &&
        !process.env.SMTP_USER.includes('your_sender_email') &&
        process.env.SMTP_PASS
    ),
  });
});

app.post('/api/payments/start', async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again before paying.' });
    const payment = await paylorPayments.startPayment(user.id, req.body);
    return res.status(201).json(payment);
  } catch (error) {
    if (error instanceof PaymentError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Paylor payment could not be started:', error?.code || error?.message || 'Unknown error');
    return res.status(503).json({ error: 'The payment request could not be started. Please try again.' });
  }
});

app.get('/api/payments/status', async (req, res) => {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again to check this payment.' });
    const payment = await paylorPayments.getStatus(user.id, req.query.reference);
    if (payment.status === 'completed') await flushEmails();
    return res.json(payment);
  } catch (error) {
    if (error instanceof PaymentError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Paylor payment status could not be loaded:', error?.code || 'service error');
    return res.status(503).json({ error: 'Payment status is temporarily unavailable.' });
  }
});

app.post('/api/payments/paylor-callback', async (req, res) => {
  try {
    const result = await paylorPayments.handleCallback(
      req.rawBody,
      req.get('x-webhook-signature')
    );
    await flushEmails();
    return res.json(result);
  } catch (error) {
    if (error instanceof PaymentError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Paylor callback could not be processed:', error?.code || error?.message || 'Unknown error');
    return res.status(503).json({ error: 'The payment notification could not be processed.' });
  }
});

// Money received on our own till, reported by Safaricom or by the phone that gets the SMS.
// The secret in the address is the only thing that lets a caller record money.
app.post('/api/receipts/:secret', async (req, res) => {
  if (!secretMatches(req.params.secret, cleanEnv(process.env.MPESA_RECEIPT_SECRET))) {
    return res.status(404).json({ error: 'Not found.' });
  }
  const accepted = { ResultCode: 0, ResultDesc: 'Accepted' };
  const receipt = parseReceipt(req.body, { shortcode: cleanEnv(process.env.MPESA_SHORTCODE) });
  if (!receipt) return res.json(accepted);
  const { error } = await supabaseAdmin.rpc('service_record_receipt', {
    p_code: receipt.code,
    p_amount_kes: receipt.amount,
  });
  if (error) {
    console.error('Could not record a received payment:', error.code || error.message);
    return res.status(503).json({ error: 'Try again.' });
  }
  await flushEmails();
  return res.json(accepted);
});

// Sends queued notification emails after an action done directly against the database
// (pasted payment code, admin decision, order update). Sends only what is already queued.
app.post('/api/emails/flush', async (req, res) => {
  const user = await getAuthenticatedUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in first.' });
  return res.json({ sent: await flushEmails() });
});

// Photos and videos are not allowed in Umalaya chats. Older photos can still be viewed below.
// Local development only. On Vercel, /api/umalaya/photo is its own function (api/umalaya-photo.js)
// so the heavy photo-screening libraries do not slow down or bloat the rest of the API.
app.post('/api/umalaya/photo', async (req, res) => {
  const handlerPath = './umalayaPhotoHandler.js';
  const { handleUmalayaPhoto } = await import(handlerPath);
  return handleUmalayaPhoto(req, res);
});

// View-once photos: only the recipient can open a photo, once. The file is deleted straight away.
app.post('/api/umalaya/photos/:messageId/view', async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Photo viewing is unavailable.' });
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again to view this photo.' });

    const messageId = String(req.params.messageId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) {
      return res.status(404).json({ error: 'This photo is no longer available.' });
    }

    const { data: message, error: messageError } = await supabaseAdmin
      .from('direct_messages')
      .select('recipient_id, context, image_path')
      .eq('id', messageId)
      .maybeSingle();
    if (messageError) throw messageError;
    if (!message || message.context !== 'umalaya' || !message.image_path || message.recipient_id !== user.id) {
      return res.status(404).json({ error: 'This photo is no longer available.' });
    }

    const { data: photo, error: downloadError } = await supabaseAdmin.storage
      .from(UMALAYA_MEDIA_BUCKET)
      .download(message.image_path);
    if (downloadError || !photo) throw downloadError || new Error('Photo storage returned no image.');
    const bytes = Buffer.from(await photo.arrayBuffer());

    // Claim the photo so it cannot be opened again (the first request wins).
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from('direct_messages')
      .update({ image_path: null, body: '[Photo opened]', read_at: new Date().toISOString() })
      .eq('id', messageId)
      .eq('image_path', message.image_path)
      .select('id');
    if (claimError) throw claimError;
    if (!claimed || claimed.length === 0) {
      return res.status(404).json({ error: 'This photo is no longer available.' });
    }

    const { error: removeError } = await supabaseAdmin.storage
      .from(UMALAYA_MEDIA_BUCKET)
      .remove([message.image_path]);
    if (removeError) console.error('Could not delete a viewed Umalaya photo:', removeError.message || 'storage error');

    return res
      .status(200)
      .set('Content-Type', 'image/jpeg')
      .set('Cache-Control', 'private, no-store')
      .set('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  } catch (error) {
    console.error('Umalaya photo could not be opened:', error?.code || error?.message || 'error');
    return res.status(503).json({ error: 'The photo could not be opened. Please try again.' });
  }
});

app.post('/api/send-otp', async (req, res) => {
  const { statusCode, body } = await otpService.sendOtp(req.body);
  return res.status(statusCode).json(body);
});

app.post('/api/verify-otp', async (req, res) => {
  const includeDiagnostics = isLocalDiagnosticRequest(req);
  const { statusCode, body } = await otpService.verifyOtp(req.body, { includeDiagnostics });
  return res.status(statusCode).json(body);
});

// On Vercel the app is exported as a serverless handler (see api/index.js);
// only start a long-running listener for local/standalone use.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`KYU CONNECT Nodemailer OTP server running on http://localhost:${PORT}`);
    transporter
      .verify()
      .then(() => console.log('SMTP authentication succeeded'))
      .catch((error) => console.error('SMTP authentication failed:', error.message));
  });
}

export default app;
