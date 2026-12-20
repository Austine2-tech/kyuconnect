import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import path from 'node:path';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { detectContactSharing } from '../src/lib/contactSafety.js';
import { createPaylorPaymentsService, PaymentError } from './paylorPayments.js';
import {
  inspectImage,
  InvalidImageError,
  isImageOcrReady,
  prepareImageOcr,
} from './imageOcr.js';
import { createOtpService } from './otpService.js';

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
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CONCURRENT_IMAGE_SCANS = 2;
const UMALAYA_MEDIA_BUCKET = 'umalaya-chat-media';
const TRENDING_MOVIES_BUCKET = 'trending-movies';
let activeImageScans = 0;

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

function contactReasonCode(reason) {
  if (!reason) return null;
  if (reason.startsWith('Phone numbers')) return 'phone_number';
  if (reason.startsWith('Social media')) return 'social_handle';
  if (reason.startsWith('Encoded')) return 'coded_text';
  if (reason.startsWith('Email addresses')) return 'link_or_domain';
  return null;
}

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

class ImageScreeningError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function decodeImagePayload(value) {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new ImageScreeningError(400, 'Choose a valid JPG or PNG image.');
  }
  const buffer = Buffer.from(value, 'base64');
  if (!buffer.length) throw new ImageScreeningError(400, 'The selected image is empty.');
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new ImageScreeningError(413, 'Images must be 5 MB or smaller.');
  }
  return buffer;
}

async function getContactReason(text) {
  const { data, error } = await supabaseAdmin.rpc('contact_sharing_reason', {
    p_text: text,
  });
  if (error) throw error;
  return data || contactReasonCode(detectContactSharing(text));
}

async function recordModerationEvent(userId, surface, reasonCode) {
  const { error } = surface === 'umalaya_image_ocr'
    ? await supabaseAdmin.rpc('record_umalaya_image_moderation_event', {
        p_user_id: userId,
        p_reason_code: reasonCode,
      })
    : await supabaseAdmin.rpc('record_campus_module_moderation_event', {
        p_user_id: userId,
        p_surface: surface,
        p_reason_code: reasonCode,
      });
  if (error) throw error;
}

async function screenUploadedImage(buffer, sourceContentType, userId, moderationSurface) {
  if (activeImageScans >= MAX_CONCURRENT_IMAGE_SCANS) {
    throw new ImageScreeningError(429, 'Photo screening is busy. Please try again shortly.');
  }

  activeImageScans += 1;
  try {
    let inspectedImage;
    try {
      inspectedImage = await inspectImage(buffer);
    } catch (error) {
      if (error instanceof InvalidImageError) {
        throw new ImageScreeningError(400, error.message);
      }
      throw error;
    }

    if (sourceContentType !== inspectedImage.sourceContentType) {
      throw new ImageScreeningError(400, 'The selected image type could not be verified.');
    }
    if (inspectedImage.text.length > 20_000) {
      throw new ImageScreeningError(422, 'The image contains too much text to screen safely.');
    }
    if (inspectedImage.text && inspectedImage.confidence < 20) {
      throw new ImageScreeningError(422, 'Image text could not be screened clearly. Choose a clearer photo.');
    }

    let reasonCode = inspectedImage.hasQrCode ? 'coded_text' : null;
    if (!reasonCode && inspectedImage.text) {
      reasonCode = await getContactReason(inspectedImage.text);
    }
    if (reasonCode) {
      await recordModerationEvent(userId, moderationSurface, reasonCode);
      throw new ImageScreeningError(
        422,
        'This photo appears to contain contact details, a social handle, or a code. It was not sent.'
      );
    }
    return inspectedImage;
  } finally {
    activeImageScans -= 1;
  }
}

function isLocalDiagnosticRequest(req) {
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  return (
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && localHosts.has(req.hostname?.toLowerCase()))
  );
}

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
    imageOcrReady: isImageOcrReady(),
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
    return res.json(result);
  } catch (error) {
    if (error instanceof PaymentError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Paylor callback could not be processed:', error?.code || error?.message || 'Unknown error');
    return res.status(503).json({ error: 'The payment notification could not be processed.' });
  }
});

app.post('/api/umalaya/upload-image', async (req, res) => {
  let uploadedPath = null;
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Image sharing is unavailable because Supabase is not configured.' });
    }

    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again before sending a photo.' });

    const recipientCode = String(req.body?.recipientUserCode || '').trim().toUpperCase();
    const imageBase64 = req.body?.imageBase64;
    if (!/^KYU-[A-F0-9]{12}$/.test(recipientCode)) {
      return res.status(400).json({ error: 'Choose a valid Umalaya conversation before sending a photo.' });
    }
    const imageBuffer = decodeImagePayload(imageBase64);

    const { data: recipient, error: recipientError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('user_code', recipientCode)
      .eq('is_suspended', false)
      .maybeSingle();
    if (recipientError) throw recipientError;
    if (!recipient || recipient.id === user.id) {
      return res.status(404).json({ error: 'That Umalaya conversation could not be found.' });
    }

    const inspectedImage = await screenUploadedImage(
      imageBuffer,
      req.body?.contentType,
      user.id,
      'umalaya_image_ocr'
    );
    if (inspectedImage.sanitizedImage.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: 'The screened photo is too large to store safely.' });
    }

    uploadedPath = `${user.id}/${recipient.id}/${crypto.randomUUID()}.jpg`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(UMALAYA_MEDIA_BUCKET)
      .upload(uploadedPath, inspectedImage.sanitizedImage, {
        contentType: inspectedImage.contentType,
        cacheControl: '0',
        upsert: false,
      });
    if (uploadError) throw uploadError;

    const { data: messageId, error: messageError } = await supabaseAdmin.rpc(
      'send_umalaya_image_message_from_server',
      {
        p_sender_id: user.id,
        p_recipient_user_code: recipientCode,
        p_image_path: uploadedPath,
      }
    );
    if (messageError) {
      const { error: cleanupError } = await supabaseAdmin.storage
        .from(UMALAYA_MEDIA_BUCKET)
        .remove([uploadedPath]);
      if (cleanupError) {
        console.error('Could not remove an undelivered Umalaya photo:', cleanupError.code || 'storage error');
      }
      uploadedPath = null;
      throw messageError;
    }

    uploadedPath = null;
    return res.json({ ok: true, messageId });
  } catch (error) {
    if (error instanceof ImageScreeningError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (uploadedPath && supabaseAdmin) {
      const { error: cleanupError } = await supabaseAdmin.storage
        .from(UMALAYA_MEDIA_BUCKET)
        .remove([uploadedPath]);
      if (cleanupError) {
        console.error('Could not remove an undelivered Umalaya photo:', cleanupError.code || 'storage error');
      }
    }
    console.error('Umalaya photo could not be sent:', error?.code || 'service error');
    return res.status(503).json({
      error: 'Photo screening or delivery is unavailable. Confirm the required Supabase migrations and try again.',
    });
  }
});

app.get('/api/umalaya/images/:messageId', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Image sharing is unavailable.' });
    }

    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again to view this photo.' });

    const messageId = String(req.params.messageId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) {
      return res.status(404).json({ error: 'Photo not found.' });
    }

    const { data: message, error: messageError } = await supabaseAdmin
      .from('direct_messages')
      .select('sender_id, recipient_id, context, image_path')
      .eq('id', messageId)
      .maybeSingle();
    if (messageError) throw messageError;
    if (
      !message ||
      message.context !== 'umalaya' ||
      !message.image_path ||
      (message.sender_id !== user.id && message.recipient_id !== user.id)
    ) {
      return res.status(404).json({ error: 'Photo not found.' });
    }

    const { data: photo, error: downloadError } = await supabaseAdmin.storage
      .from(UMALAYA_MEDIA_BUCKET)
      .download(message.image_path);
    if (downloadError || !photo) throw downloadError || new Error('Photo storage returned no image.');

    const contentType = message.image_path.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
    res
      .status(200)
      .set('Content-Type', contentType)
      .set('Cache-Control', 'private, no-store')
      .set('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(await photo.arrayBuffer()));
  } catch (error) {
    console.error('Umalaya photo could not be loaded:', error?.code || error?.message || 'Unknown error');
    return res.status(503).json({ error: 'The photo could not be loaded. Please try again.' });
  }
});

app.post('/api/trending-movies/upload-image', async (req, res) => {
  let uploadedPath = null;
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Trending Movies is unavailable because Supabase is not configured.' });
    }

    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again before uploading a movie poster.' });

    const title = String(req.body?.title || '').trim();
    if (title.length < 1 || title.length > 120) {
      return res.status(400).json({ error: 'Movie titles must be 1 to 120 characters.' });
    }

    const titleReason = await getContactReason(title);
    if (titleReason) {
      await recordModerationEvent(user.id, 'trending_movie_title', titleReason);
      return res.status(422).json({ error: 'Contact details, links, and social handles are prohibited.' });
    }

    const imageBuffer = decodeImagePayload(req.body?.imageBase64);
    const inspectedImage = await screenUploadedImage(
      imageBuffer,
      req.body?.contentType,
      user.id,
      'trending_movie_image'
    );
    if (inspectedImage.sanitizedImage.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: 'The screened poster is too large to store safely.' });
    }

    uploadedPath = `${crypto.randomUUID()}.jpg`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(TRENDING_MOVIES_BUCKET)
      .upload(uploadedPath, inspectedImage.sanitizedImage, {
        contentType: 'image/jpeg',
        cacheControl: '0',
        upsert: false,
      });
    if (uploadError) throw uploadError;

    const { data: movieId, error: movieError } = await supabaseAdmin.rpc(
      'create_trending_movie_from_server',
      {
        p_creator_id: user.id,
        p_title: title,
        p_image_path: uploadedPath,
      }
    );
    if (movieError) {
      const { error: cleanupError } = await supabaseAdmin.storage
        .from(TRENDING_MOVIES_BUCKET)
        .remove([uploadedPath]);
      if (cleanupError) {
        console.error('Could not remove an unlisted movie poster:', cleanupError.code || 'storage error');
      }
      uploadedPath = null;
      throw movieError;
    }

    uploadedPath = null;
    return res.json({ ok: true, movieId });
  } catch (error) {
    if (error instanceof ImageScreeningError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (uploadedPath && supabaseAdmin) {
      const { error: cleanupError } = await supabaseAdmin.storage
        .from(TRENDING_MOVIES_BUCKET)
        .remove([uploadedPath]);
      if (cleanupError) {
        console.error('Could not remove an unlisted movie poster:', cleanupError.code || 'storage error');
      }
    }
    console.error('Trending movie poster could not be uploaded:', error?.code || 'service error');
    return res.status(503).json({
      error: 'Poster screening or delivery is unavailable. Confirm the campus module migration and try again.',
    });
  }
});

app.get('/api/trending-movies/images/:movieId', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Trending Movies images are unavailable.' });
    }

    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in again to view this poster.' });

    const movieId = String(req.params.movieId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(movieId)) {
      return res.status(404).json({ error: 'Movie poster not found.' });
    }

    const { data: movie, error: movieError } = await supabaseAdmin
      .from('trending_movies')
      .select('image_path')
      .eq('id', movieId)
      .maybeSingle();
    if (movieError) throw movieError;
    if (!movie?.image_path) return res.status(404).json({ error: 'Movie poster not found.' });

    const { data: poster, error: downloadError } = await supabaseAdmin.storage
      .from(TRENDING_MOVIES_BUCKET)
      .download(movie.image_path);
    if (downloadError || !poster) throw downloadError || new Error('Poster storage returned no image.');

    res
      .status(200)
      .set('Content-Type', 'image/jpeg')
      .set('Cache-Control', 'private, no-store')
      .set('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(await poster.arrayBuffer()));
  } catch (error) {
    console.error('Trending movie poster could not be loaded:', error?.code || 'service error');
    return res.status(503).json({ error: 'The movie poster could not be loaded. Please try again.' });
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
    prepareImageOcr()
      .then(() => console.log('Umalaya image OCR ready (English model)'))
      .catch((error) =>
        console.error('Umalaya image OCR is unavailable; photo uploads will be denied:', error?.message || 'Unknown error')
      );
    transporter
      .verify()
      .then(() => console.log('SMTP authentication succeeded'))
      .catch((error) => console.error('SMTP authentication failed:', error.message));
  });
}

export default app;
