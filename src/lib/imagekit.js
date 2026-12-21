import { supabase } from './supabase';

const configuredApiUrl = String(import.meta.env.VITE_OTP_API_URL || '').trim();
const API_BASE = import.meta.env.DEV ? (configuredApiUrl || 'http://localhost:4000').replace(/\/+$/, '') : '';
const IK_HOST = 'https://ik.imagekit.io/';

export function isImageKitUrl(value) {
  return typeof value === 'string' && value.startsWith(IK_HOST);
}

// Resized, compressed, auto-format version of an ImageKit image. Other URLs pass through unchanged.
export function ikImage(url, width = 800) {
  if (!isImageKitUrl(url)) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}tr=w-${width},q-75,f-auto`;
}

/**
 * Upload a photo to ImageKit. Returns the image URL, or null when ImageKit is not set up
 * (callers then fall back to Supabase storage so uploads never break).
 * folder example: 'feed' -> stored under /feed/<userId>/
 */
export async function uploadToImageKit(file, folder) {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) return null;

    const authResponse = await fetch(`${API_BASE}/api/imagekit/auth`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!authResponse.ok) return null;
    const auth = await authResponse.json();

    const extension = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const form = new FormData();
    form.append('file', file);
    form.append('fileName', `${crypto.randomUUID()}.${extension}`);
    form.append('folder', `/${folder}/${auth.userId}`);
    form.append('useUniqueFileName', 'false');
    form.append('publicKey', auth.publicKey);
    form.append('signature', auth.signature);
    form.append('expire', String(auth.expire));
    form.append('token', auth.token);

    const uploadResponse = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
      method: 'POST',
      body: form,
    });
    if (!uploadResponse.ok) return null;
    const result = await uploadResponse.json();
    return typeof result.url === 'string' ? result.url : null;
  } catch {
    return null;
  }
}
