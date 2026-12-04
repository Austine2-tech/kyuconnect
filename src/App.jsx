import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, ShieldCheck, Sparkles } from 'lucide-react';
import { supabase, isSupabaseConfigured } from './lib/supabase';

export default function App() {
  const [connectionStatus, setConnectionStatus] = useState('checking');
  const [statusDetail, setStatusDetail] = useState('Verifying Supabase connection...');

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
    <main className="min-h-screen bg-[#060813] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-purple-500/30 bg-[#0d1126] p-8 shadow-2xl shadow-purple-950/40">
        <div className="flex items-center gap-3 mb-4">
          <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center">
            <Sparkles className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">KYU CONNECT</h1>
            <p className="text-xs uppercase tracking-widest text-pink-400">Meet. Connect. Explore.</p>
          </div>
        </div>

        <p className="text-sm text-slate-300 mb-6">
          Phase 0 — Step 00.05 Environment Verification
        </p>

        <div className="space-y-3 text-sm">
          <div className="flex items-center justify-between rounded-xl bg-[#070a18] border border-slate-800 px-4 py-3">
            <span className="text-slate-300">Tailwind CSS Theme</span>
            <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
              <CheckCircle2 className="h-4 w-4" /> Active
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-[#070a18] border border-slate-800 px-4 py-3">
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

          <div className="rounded-xl bg-[#070a18] border border-slate-800 px-4 py-3">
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
    </main>
  );
}
