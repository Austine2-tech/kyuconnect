import { useEffect, useRef, useState } from 'react';
import { TERMS } from '../lib/terms';
import { PRIMARY, SECONDARY } from '../lib/ui';

export default function TermsDialog({ onAccept, onDecline }) {
  const [adult, setAdult] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onDecline();
      }}
      aria-labelledby="terms-title"
      className="m-auto max-h-[90dvh] w-[min(34rem,calc(100vw-2rem))] rounded-2xl border border-slate-700 bg-[#0c1024] p-0 text-slate-200 backdrop:bg-black/80"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="border-b border-slate-800 p-4">
          <h2 id="terms-title" className="text-base font-bold text-white">Before you join KYU CONNECT</h2>
          <p className="mt-1 text-xs text-slate-400">Read and accept these terms and conditions to create your account.</p>
        </header>
        <div tabIndex={0} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs leading-relaxed">
          {TERMS.map(([title, text]) => (
            <section key={title}>
              <h3 className="font-semibold text-white">{title}</h3>
              <p className="mt-0.5 text-slate-300">{text}</p>
            </section>
          ))}
        </div>
        <footer className="space-y-3 border-t border-slate-800 p-4 text-xs">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} className="mt-0.5 h-4 w-4" />
            <span>I am 18 years or older.</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 h-4 w-4" />
            <span>I have read and accept the terms and conditions.</span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onDecline} className={SECONDARY}>Decline</button>
            <button type="button" disabled={!adult || !agreed} onClick={onAccept} className={PRIMARY}>Accept and join</button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
