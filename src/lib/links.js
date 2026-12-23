// Finds web addresses, email addresses and phone numbers in plain text.
const TLDS = 'com|org|net|co\\.ke|ac\\.ke|or\\.ke|go\\.ke|ke|io|app|me|info|edu';
const PATTERN = new RegExp(
  [
    '(?<url>(?:https?:\\/\\/|www\\.)[^\\s<>"]+)',
    '(?<email>[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\\.[A-Z0-9-]+)+)',
    `(?<domain>(?<![\\w@.-])(?:[A-Z0-9-]+\\.)+(?:${TLDS})(?![\\w-])(?:\\/[^\\s<>"]*)?)`,
    '(?<phone>(?<![\\w+])(?:\\+\\d{1,3}[ -]?|0)[17]\\d{2}[ -]?\\d{3}[ -]?\\d{3}(?![\\w]))',
  ].join('|'),
  'gi'
);

export function splitLinks(text) {
  const source = String(text ?? '');
  const parts = [];
  let last = 0;
  for (const match of source.matchAll(PATTERN)) {
    const { url, email, domain, phone } = match.groups;
    // Full stops and brackets that end a sentence are not part of the address.
    const value = url || domain ? match[0].replace(/[.,;:!?)\]}'"]+$/, '') : match[0];
    if (!value) continue;
    let href;
    if (email) href = `mailto:${value}`;
    else if (phone) href = `tel:${value.replace(/[ -]/g, '')}`;
    else href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    if (match.index > last) parts.push({ text: source.slice(last, match.index) });
    parts.push({ text: value, href });
    last = match.index + value.length;
  }
  if (last < source.length) parts.push({ text: source.slice(last) });
  return parts;
}
