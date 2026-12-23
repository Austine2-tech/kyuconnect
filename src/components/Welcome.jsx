import { PartyPopper } from 'lucide-react';
import { PRIMARY } from '../lib/ui';

const COLOURS = ['#d946ef', '#22c55e', '#38bdf8', '#f59e0b', '#f43f5e'];
// Fixed positions, so the confetti is the same on every render.
const PIECES = Array.from({ length: 40 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  delay: `${(i % 10) * 0.12}s`,
  duration: `${2.4 + (i % 5) * 0.35}s`,
  colour: COLOURS[i % COLOURS.length],
}));

export default function Welcome({ name, onClose }) {
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" className="fixed inset-0 z-[60] grid place-items-center overflow-hidden bg-black/80 p-4">
      {PIECES.map((piece, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="kyu-confetti"
          style={{ left: piece.left, background: piece.colour, animationDelay: piece.delay, animationDuration: piece.duration }}
        />
      ))}
      <div className="kyu-pop relative w-full max-w-sm rounded-3xl border border-fuchsia-500/50 bg-[#0c1024] p-6 text-center">
        <PartyPopper className="mx-auto h-12 w-12 text-amber-300" />
        <h2 id="welcome-title" className="mt-3 text-xl font-bold text-white">Congratulations{name ? `, ${name}` : ''}!</h2>
        <p className="mt-2 text-sm text-slate-300">You are now a member of KYU CONNECT. Meet. Connect. Explore.</p>
        <button type="button" autoFocus onClick={onClose} className={`${PRIMARY} mt-5 w-full`}>Start exploring</button>
      </div>
    </div>
  );
}
