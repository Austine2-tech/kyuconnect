import { useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const APK_URL =
  'https://github.com/Austine2-tech/kyuconnect/releases/latest/download/app-debug.apk';
// "Not now" hides the prompt until the next page load or login, so it keeps coming back.

function shouldShowBanner() {
  if (typeof window === 'undefined') return false;
  const isAndroid = /android/i.test(navigator.userAgent || '');
  // Already inside the installed app (Capacitor) or an installed PWA: nothing to offer.
  const insideApp = Boolean(window.Capacitor?.isNativePlatform?.());
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches;
  if (!isAndroid || insideApp || standalone) return false;
  return true;
}

export default function InstallAppBanner() {
  const { user } = useAuth();
  const userId = user?.id || '';
  const [dismissedFor, setDismissedFor] = useState('');
  // Offer the app whenever someone is signed in, and again after every new login.
  const eligible = useMemo(() => (userId ? shouldShowBanner() : false), [userId]);

  if (!eligible || dismissedFor === userId) return null;

  function dismiss() {
    setDismissedFor(userId);
  }

  return (
    <div
      role="dialog"
      aria-label="Install the KYU CONNECT Android app"
      className="fixed inset-x-3 bottom-20 z-50 mx-auto max-w-md rounded-2xl border border-purple-500/40 bg-[#0d1126]/95 p-3 shadow-2xl shadow-purple-900/40 backdrop-blur"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="absolute right-2 top-2 rounded-full p-1 text-slate-400 hover:text-white cursor-pointer"
      >
        <X className="h-4 w-4" />
      </button>
      <p className="pr-6 text-sm font-semibold text-white">Get the KYU CONNECT app</p>
      <p className="mt-0.5 text-xs text-slate-300">
        Install our Android app for faster access. After the download, open the file and, if
        Android asks, allow &ldquo;Install unknown apps&rdquo; for your browser.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <a
          href={APK_URL}
          download
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 px-4 py-2 text-xs font-semibold text-white"
        >
          <Download className="h-3.5 w-3.5" />
          Download app (APK)
        </a>
        <button
          type="button"
          onClick={dismiss}
          className="rounded-xl px-3 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
