import { SECONDARY } from '../lib/ui';

export default function LoadError({ message, onRetry }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
      <span className="min-w-0 break-words">{message}</span>
      <button type="button" onClick={onRetry} className={SECONDARY}>Try again</button>
    </div>
  );
}
