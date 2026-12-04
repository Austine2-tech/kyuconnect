import { useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  MapPin,
  Lock,
  Mail,
  User,
  Calendar,
  LogOut,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { AuthProvider, useAuth, isAtLeast18, isKyuEmail } from './context/AuthContext';

function AuthPortal() {
  const { user, profile, loading, signUpStudent, signInStudent, signOutStudent } = useAuth();
  const [mode, setMode] = useState('signup'); // 'signup' | 'login'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', text: string }
  const [heroImgError, setHeroImgError] = useState(false);

  const emailLooksKyu = isKyuEmail(email);
  const dobLooks18Plus = isAtLeast18(dateOfBirth);

  async function handleSubmit(e) {
    e.preventDefault();
    setFeedback(null);

    if (mode === 'signup') {
      if (!emailLooksKyu) {
        setFeedback({
          type: 'error',
          text: 'Registration requires a Kirinyaga University email (@kyu.ac.ke or @students.kyu.ac.ke).',
        });
        return;
      }
      if (!dobLooks18Plus || !ageConfirmed) {
        setFeedback({
          type: 'error',
          text: 'You must enter a valid 18+ birth date and confirm you are 18 or older.',
        });
        return;
      }
    }

    setSubmitting(true);
    const result =
      mode === 'signup'
        ? await signUpStudent({ fullName, email, password, dateOfBirth })
        : await signInStudent({ email, password });
    setSubmitting(false);

    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
      return;
    }

    if (mode === 'signup') {
      if (result.data?.session) {
        setFeedback({
          type: 'success',
          text: 'Account created and verified! Welcome to KYU CONNECT.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: 'Check your KyU inbox to confirm your email address, then log in.',
        });
      }
    }
  }

  return (
    <main className="relative min-h-screen bg-[#060813] text-slate-100 flex items-center justify-center p-4 sm:p-6 overflow-hidden">
      {/* Kirinyaga University Full-Bleed Campus Backdrop */}
      {!heroImgError && (
        <img
          src="/kyu-connect.jpeg"
          alt="Kirinyaga University Kilele Tuition Block"
          onError={() => setHeroImgError(true)}
          className="absolute inset-0 h-full w-full object-cover opacity-25 scale-105 pointer-events-none"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#060813]/80 via-[#060813]/85 to-[#060813] pointer-events-none" />

      <div className="relative z-10 max-w-lg w-full rounded-2xl border border-purple-500/30 bg-[#0d1126]/95 backdrop-blur-md overflow-hidden shadow-2xl shadow-purple-950/50">
        {/* Campus Banner */}
        <div className="relative h-36 w-full bg-gradient-to-r from-purple-900/80 via-[#15193b] to-pink-900/70 overflow-hidden">
          {!heroImgError && (
            <img
              src="/kyu-connect.jpeg"
              alt="Kirinyaga University"
              onError={() => setHeroImgError(true)}
              className="h-full w-full object-cover object-center opacity-75"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d1126] via-[#0d1126]/40 to-transparent" />
          <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#060813]/85 border border-purple-400/30 px-3 py-1 text-xs text-purple-200">
            <MapPin className="h-3.5 w-3.5 text-pink-400" />
            Kirinyaga University • 18+ Verified
          </div>
        </div>

        <div className="p-6 sm:p-8 -mt-8 relative">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-600/30">
                <Sparkles className="h-6 w-6 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">KYU CONNECT</h1>
                <p className="text-xs uppercase tracking-widest text-pink-400">
                  Meet. Connect. Explore.
                </p>
              </div>
            </div>

            {user && (
              <button
                type="button"
                onClick={signOutStudent}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#070a18] px-3 py-1.5 text-xs text-slate-300 hover:border-pink-500/50 hover:text-white transition"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-purple-300">
              Checking campus session...
            </div>
          ) : user ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#070a18] border border-emerald-500/30 p-4">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm mb-1">
                  <ShieldCheck className="h-4 w-4" /> Verified Student Session Active
                </div>
                <p className="text-sm text-white font-medium">
                  {profile?.full_name || user.user_metadata?.full_name || 'KyU Student'}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">{user.email}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#070a18] border border-slate-800 p-3">
                  <span className="text-slate-400 block mb-1">KyU Domain Status</span>
                  <span className="text-emerald-400 font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {profile?.is_kyu_verified ? 'KyU Email Verified' : 'Standard Email'}
                  </span>
                </div>
                <div className="rounded-xl bg-[#070a18] border border-slate-800 p-3">
                  <span className="text-slate-400 block mb-1">Safety &amp; Age Gate</span>
                  <span className="text-purple-300 font-medium inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-pink-400" /> 18+ Guardrail Active
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-400 pt-1">
                Phase 1 Auth &amp; 18+ profile trigger wired. Next up: Student Profile Builder &amp; Admin-Assisted Introductions.
              </p>
            </div>
          ) : (
            <>
              {/* Mode Tabs */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#070a18] p-1 border border-slate-800 mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setFeedback(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    mode === 'signup'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Join KYU CONNECT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setFeedback(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    mode === 'login'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Student Login
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
                {mode === 'signup' && (
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Full Name</label>
                    <div className="relative">
                      <User className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g., Wanjiku Mwangi"
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Kirinyaga University Email
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@students.kyu.ac.ke"
                      className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                  {mode === 'signup' && email.length > 0 && (
                    <p
                      className={`text-[11px] mt-1 ${
                        emailLooksKyu ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {emailLooksKyu
                        ? 'Valid Kirinyaga University domain detected.'
                        : 'Must end with @kyu.ac.ke or @students.kyu.ac.ke'}
                    </p>
                  )}
                </div>

                {mode === 'signup' && (
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      Date of Birth (18+ Required)
                    </label>
                    <div className="relative">
                      <Calendar className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="date"
                        required
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                    {dateOfBirth && (
                      <p
                        className={`text-[11px] mt-1 ${
                          dobLooks18Plus ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {dobLooks18Plus
                          ? 'Age requirement (18+) met.'
                          : 'Access denied: must be at least 18 years old.'}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Password</label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                </div>

                {mode === 'signup' && (
                  <label className="flex items-start gap-2.5 rounded-xl bg-[#070a18] border border-slate-800 p-3 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ageConfirmed}
                      onChange={(e) => setAgeConfirmed(e.target.checked)}
                      className="mt-0.5 accent-pink-500"
                    />
                    <span>
                      I confirm I am <strong>18 years or older</strong>, a Kirinyaga University
                      student, and agree to KYU CONNECT&apos;s campus safety guidelines.
                    </span>
                  </label>
                )}

                {feedback && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                      feedback.type === 'success'
                        ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                    }`}
                  >
                    {feedback.type === 'success' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    )}
                    <span>{feedback.text}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 py-2.5 font-semibold text-white shadow-lg shadow-purple-700/30 hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
                >
                  {submitting
                    ? 'Processing...'
                    : mode === 'signup'
                    ? 'Create Verified Student Account'
                    : 'Sign In to KYU CONNECT'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthPortal />
    </AuthProvider>
  );
}