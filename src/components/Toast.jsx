import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

// A small pop-up that shows a message and disappears by itself (also closable).
export default function Toast({ message, type = 'error', onClose, duration = 6000 }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(() => onClose?.(), duration);
    return () => window.clearTimeout(timer);
  }, [message, duration, onClose]);

  if (!message) return null;
  const success = type === 'success';
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex justify-center px-3">
      <div
        role={success ? 'status' : 'alert'}
        className={`pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-xl border p-3 text-xs shadow-2xl backdrop-blur ${
          success
            ? 'border-emerald-500/50 bg-emerald-950/95 text-emerald-100'
            : 'border-rose-500/50 bg-rose-950/95 text-rose-100'
        }`}
      >
        {success ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
        <span className="min-w-0 flex-1 break-words">{message}</span>
        <button type="button" onClick={onClose} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
