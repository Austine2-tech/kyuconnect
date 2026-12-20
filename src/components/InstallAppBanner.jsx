import { useState } from 'react';
import { Download, X } from 'lucide-react';

const APK_URL =
  'https://github.com/Austine2-tech/kyuconnect/releases/latest/download/app-debug.apk';
const DISMISS_KEY = 'kyu-install-banner-dismissed-at';
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

function shouldShowBanner() {
  if (typeof window === 'undefined') return false;
  const isAndroid = /android/i.test(navigator.userAgent || '');
  // Already inside the installed app (Capacitor) or an installed PWA: nothing to offer.
  const insideApp = Boolean(window.Capacitor?.isNativePlatform?.());
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches;
  if (!isAndroid || insideApp || standalone) return false;
  try {
    const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
    if (dismissedAt && Date.now() - dismissedAt < SNOOZE_MS) return false;
  } catch {
    // Storage can be blocked (private mode); just show the banner.
  }
  return true;
}

export default function InstallAppBanner() {
  const [visible, setVisible] = useState(shouldShowBanner);

  if (!visible) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures.
    }
    setVisible(false);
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
