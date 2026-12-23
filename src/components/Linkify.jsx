import { splitLinks } from '../lib/links';

// Text with tappable web, email and phone links. React escapes everything else.
export default function Linkify({ text }) {
  return splitLinks(text).map((part, i) => (part.href ? (
    <a
      key={i}
      href={part.href}
      target={part.href.startsWith('http') ? '_blank' : undefined}
      rel="noopener noreferrer nofollow"
      onClick={(event) => event.stopPropagation()}
      className="[overflow-wrap:anywhere] text-sky-300 underline underline-offset-2 hover:text-sky-200"
    >
      {part.text}
    </a>
  ) : part.text));
}
