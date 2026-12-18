import { createClient } from '@supabase/supabase-js';

// Vercel/.env values are often pasted with quotes, spaces, a trailing slash or
// the /rest/v1 suffix. Normalise them so a harmless paste mistake can't break login.
function cleanEnv(value) {
  return String(value ?? '').trim().replace(/^["']+|["']+$/g, '').trim();
}

const supabaseUrl = cleanEnv(import.meta.env.VITE_SUPABASE_URL)
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const supabaseAnonKey = cleanEnv(import.meta.env.VITE_SUPABASE_ANON_KEY);

const urlLooksValid = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(supabaseUrl)
  || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(supabaseUrl);

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    urlLooksValid &&
    !supabaseUrl.includes('your-project-id') &&
    !supabaseAnonKey.includes('your-public-anon-key')
);

if (!isSupabaseConfigured) {
  // Names only, never values, so this is safe to leave in production.
  console.error('[KYU CONNECT] Supabase is not configured correctly.', {
    VITE_SUPABASE_URL: supabaseUrl ? (urlLooksValid ? 'set' : 'set but not a valid https://<ref>.supabase.co URL') : 'MISSING',
    VITE_SUPABASE_ANON_KEY: supabaseAnonKey ? 'set' : 'MISSING',
  });
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
