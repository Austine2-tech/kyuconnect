import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { PhotoRejectedError, screenPhoto } from './photoScreening.js';
import './traceHints.js';

const BUCKET = 'umalaya-chat-media';
const MAX_BASE64_LENGTH = 3_000_000; // ~2.2 MB image; the app sends a compressed ~300 KB JPEG

function cleanEnv(value) {
  return String(value ?? '').trim().replace(/^['"]|['"]$/g, '').trim();
}

let adminClient;
function getAdmin() {
  if (adminClient) return adminClient;
  const url = cleanEnv(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const key = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) return null;
  adminClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return adminClient;
}

let busy = 0;

// POST /api/umalaya/photo  { recipientUmalayaId, imageBase64 }
// Screens the photo (person only, no text/codes), stores it privately and sends it as a view-once message.
export async function handleUmalayaPhoto(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const admin = getAdmin();
  if (!admin) return res.status(503).json({ error: 'Photo sharing is unavailable right now.' });

  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  const { data: authData, error: authError } = token ? await admin.auth.getUser(token) : { error: true };
  const user = authData?.user;
  if (authError || !user) return res.status(401).json({ error: 'Sign in again before sending a photo.' });

  const recipientUmalayaId = String(req.body?.recipientUmalayaId || '').trim().toUpperCase();
  const imageBase64 = String(req.body?.imageBase64 || '');
  if (!/^UML-[A-Z0-9]{6,12}$/.test(recipientUmalayaId)) {
    return res.status(400).json({ error: 'Choose a valid conversation first.' });
  }
  if (!imageBase64 || imageBase64.length > MAX_BASE64_LENGTH) {
    return res.status(413).json({ error: 'The photo is too large. Choose a smaller one.' });
  }
  if (busy >= 2) return res.status(429).json({ error: 'Photo checking is busy. Try again in a moment.' });

  busy += 1;
  let uploadedPath = null;
  try {
    const { data: recipient, error: recipientError } = await admin
      .from('profiles')
      .select('id')
      .eq('umalaya_id', recipientUmalayaId)
      .eq('is_suspended', false)
      .maybeSingle();
    if (recipientError) throw recipientError;
    if (!recipient || recipient.id === user.id) {
      return res.status(404).json({ error: 'That conversation could not be found.' });
    }

    let screened;
    try {
      screened = await screenPhoto(Buffer.from(imageBase64.replace(/^data:[^,]+,/, ''), 'base64'));
    } catch (error) {
      if (error instanceof PhotoRejectedError) {
        return res.status(422).json({ error: error.message, code: error.code });
      }
      console.error('Umalaya photo screening failed:', error?.message || error);
      // Never send a photo that could not be checked.
      return res.status(503).json({ error: 'Photo checking is unavailable right now. Please try again later.' });
    }

    uploadedPath = `${user.id}/${recipient.id}/${crypto.randomUUID()}.jpg`;
    const { error: uploadError } = await admin.storage.from(BUCKET).upload(uploadedPath, screened.image, {
      contentType: 'image/jpeg',
      cacheControl: '0',
      upsert: false,
    });
    if (uploadError) throw uploadError;

    const { data: messageId, error: sendError } = await admin.rpc('send_umalaya_photo_from_server', {
      p_sender_id: user.id,
      p_recipient_umalaya_id: recipientUmalayaId,
      p_image_path: uploadedPath,
    });
    if (sendError) {
      await admin.storage.from(BUCKET).remove([uploadedPath]);
      uploadedPath = null;
      return res.status(403).json({ error: sendError.message || 'The photo could not be sent.' });
    }
    uploadedPath = null;
    return res.json({ ok: true, messageId });
  } catch (error) {
    if (uploadedPath) await admin.storage.from(BUCKET).remove([uploadedPath]);
    console.error('Umalaya photo could not be sent:', error?.code || error?.message || 'error');
    return res.status(503).json({ error: 'The photo could not be sent. Please try again.' });
  } finally {
    busy -= 1;
  }
}
