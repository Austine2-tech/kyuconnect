export const CONTACT_SHARING_NOTICE =
  'Contact details, links, social handles, and coded contact-sharing are prohibited.';

export function detectContactSharing(text = '') {
  const normalized = String(text)
    .replace(/[\u00ad\u200b-\u200f\uFEFF]/g, '')
    .replace(/\b(?:at|arroba)\b/gi, '@')
    .replace(/\b(?:dot|period)\b/gi, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const compact = normalized.replace(/[^a-z0-9@+./]/g, '');
  const leet = compact.replace(/[013457]/g, (char) => ({
    0: 'o',
    1: 'i',
    3: 'e',
    4: 'a',
    5: 's',
    7: 't',
  })[char]);
  const digits = normalized.replace(/\D/g, '');

  if (
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(normalized) ||
    /(?:https?:\/\/|www\.)/i.test(normalized) ||
    /\b(?:[a-z0-9-]+\.)+(?:com|org|net|ke|co\.ke|me|io|app|dev)\b/i.test(normalized) ||
    /(?:gmail|yahoo|outlook|hotmail|icloud|protonmail)dot(?:com|net|org|ke)/i.test(compact)
  ) {
    return 'Email addresses, links, and domains are prohibited.';
  }
  if (digits.length >= 7) {
    return 'Phone numbers and long digit sequences are prohibited.';
  }
  if (
    /@[a-z0-9_.-]{2,}/i.test(normalized) ||
    /(?:whatsapp|w\.?app|wa\.me|telegram|t\.me|snapchat|instagram|insta|tiktok|twitter|discord|facebook|signal|wechat)/i.test(normalized) ||
    /(?:whatsapp|telegram|instagram|insta|snapchat|tiktok|twitter|discord|facebook|signal|wechat)/i.test(leet)
  ) {
    return 'Social media handles and contact-sharing cues are prohibited.';
  }
  if (
    /(?:^|[^a-z0-9])[a-z0-9+/]{20,}={0,2}(?:$|[^a-z0-9])/i.test(normalized) &&
      /[0-9+/=]/.test(normalized) ||
    /(?:^|[^a-f0-9])[a-f0-9]{16,}(?:$|[^a-f0-9])/i.test(normalized)
  ) {
    return 'Encoded or coded contact-sharing is prohibited.';
  }
  return null;
}

export async function validateUserText(supabase, surface, text) {
  const { data, error } = await supabase.rpc('validate_user_text', {
    p_surface: surface,
    p_text: text,
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result) throw new Error('Content validation could not be confirmed.');
  return result;
}
