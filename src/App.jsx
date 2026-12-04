import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, ShieldCheck, Sparkles, MapPin } from 'lucide-react';
import { supabase, isSupabaseConfigured } from './lib/supabase';

export default function App() {
  const [connectionStatus, setConnectionStatus] = useState('checking');
  const [statusDetail, setStatusDetail] = useState('Verifying Supabase connection...');
  const [heroImgError, setHeroImgError] = useState(false);

  useEffect(() => {
    async function verifyEnvironment() {
      if (!isSupabaseConfigured || !supabase) {
        setConnectionStatus('error');
        setStatusDetail('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env.local');
        return;
      }

      try {
        const { error } = await supabase.auth.getSession();
        if (error) {
          setConnectionStatus('error');
          setStatusDetail(error.message);
        } else {
          setConnectionStatus('connected');
          setStatusDetail('Connected to Supabase Auth & API endpoint successfully.');
        }
      } catch (err) {
        setConnectionStatus('error');
        setStatusDetail(err?.message || 'Unexpected error contacting Supabase.');
      }
    }

    verifyEnvironment();
  }, []);

  const envBadgeClass = isSupabaseConfigured
    ? 'inline-flex items-center gap-1.5 font-medium text-emerald-400'
    : 'inline-flex items-center gap-1.5 font-medium text-amber-400';

  const supabaseBadgeClass =
    connectionStatus === 'connected'
      ? 'inline-flex items-center gap-1.5 font-medium text-emerald-400'
      : connectionStatus === 'checking'
      ? 'inline-flex items-center gap-1.5 font-medium text-purple-400'
      : 'inline-flex items-center gap-1.5 font-medium text-rose-400';

  return (
    <main className="relative min-h-screen bg-[#060813] text-slate-100 flex items-center justify-center p-6 overflow-hidden">
      {/* Kirinyaga University Full-Bleed Campus Backdrop */}
      {!heroImgError && (
        <img
          src="/kyu-connect.jpeg"
          alt="Kirinyaga University Kilele Tuition Block"
          onError={() => setHeroImgError(true)}
          className="absolute inset-0 h-full w-full object-cover opacity-30 scale-105 pointer-events-none"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#060813]/75 via-[#060813]/85 to-[#060813] pointer-events-none" />

      <div className="relative z-10 max-w-lg w-full rounded-2xl border border-purple-500/30 bg-[#0d1126]/90 backdrop-blur-md overflow-hidden shadow-2xl shadow-purple-950/50">
        {/* Campus Card Header Banner */}
        <div className="relative h-40 w-full bg-gradient-to-r from-purple-900/80 via-[#15193b] to-pink-900/70 overflow-hidden">
          {!heroImgError && (
            <img
              src="/kyu-connect.jpeg"
              alt="Kirinyaga University"
              onError={() => setHeroImgError(true)}
              className="h-full w-full object-cover object-center opacity-80"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d1126] via-[#0d1126]/35 to-transparent" />
          <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#060813]/80 border border-purple-400/30 px-3 py-1 text-xs text-purple-200 backdrop-blur-sm">
            <MapPin className="h-3.5 w-3.5 text-pink-400" />
            Kirinyaga University • Kutus
          </div>
        </div>

        <div className="p-8 -mt-8 relative">
          <div className="flex items-center gap-3 mb-4">
            <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-600/30">
              <Sparkles className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">KYU CONNECT</h1>
              <p className="text-xs uppercase tracking-widest text-pink-400">Meet. Connect. Explore.</p>
            </div>
          </div>

          <p className="text-sm text-slate-300 mb-6">
            Phase 0 Complete — Ready for Database Schema &amp; Auth
          </p>

          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-[#070a18]/90 border border-slate-800 px-4 py-3">
              <span className="text-slate-300">Tailwind CSS Theme</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 className="h-4 w-4" /> Active
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[#070a18]/90 border border-slate-800 px-4 py-3">
              <span className="text-slate-300">Environment Variables</span>
              <span className={envBadgeClass}>
                {isSupabaseConfigured ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Loaded
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4" /> Missing
                  </>
                )}
              </span>
            </div>

            <div className="rounded-xl bg-[#070a18]/90 border border-slate-800 px-4 py-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-slate-300">Supabase Client</span>
                <span className={supabaseBadgeClass}>
                  <ShieldCheck className="h-4 w-4" />
                  {connectionStatus === 'connected'
                    ? 'Connected'
                    : connectionStatus === 'checking'
                    ? 'Checking...'
                    : 'Error'}
                </span>
              </div>
              <p className="text-xs text-slate-400">{statusDetail}</p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}