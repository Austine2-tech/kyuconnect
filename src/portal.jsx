import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  MapPin,
  Lock,
  Phone,
  User,
  LogOut,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import CampusEventsHub from './components/CampusEventsHub';
import CampusMarketplaceHub from './components/CampusMarketplaceHub';
import SupportHub from './components/SupportHub';
import { useAuth, isValidKenyanPhone, normalizeKenyanPhone } from './context/AuthContext';
import { supabase } from './lib/supabase';
import ProfileSetup from './components/ProfileSetup';
import IntroductionsHub from './components/IntroductionsHub';
import SafetyReportModal from './components/SafetyReportModal';
import CampusFeed from './components/CampusFeed';
import UmalayaHub from './components/UmalayaHub';

export function AuthPortal() {
  const {
    user,
    profile,
    loading,
    signUpStudent,
    signInStudent,
    sendPasswordReset,
    verifySignupOtp,
    verifyRecoveryOtp,
    updatePassword,
    isPasswordRecovery,
    clearPasswordRecovery,
    signOutStudent,
    refreshProfile,
  } = useAuth();

  const [mode, setMode] = useState('signup');
  const [activeTab, setActiveTab] = useState('feed');
  const [directoryMembers, setDirectoryMembers] = useState([]);
  const [selectedIntroTarget, setSelectedIntroTarget] = useState('');
  const [reportingMember, setReportingMember] = useState(null);
  const [dirVersion, setDirVersion] = useState(0);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [authView, setAuthView] = useState('form');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [heroImgError, setHeroImgError] = useState(false);

  const phoneIsValid = isValidKenyanPhone(phone);
  const normalizedPhone = normalizeKenyanPhone(phone);

  useEffect(() => {
    if (!supabase || !user) return;
    supabase
      .from('profiles')
      .select('id, user_code, username, full_name, course, year_of_study, school_faculty')
      .neq('id', user.id)
      .then(({ data }) => setDirectoryMembers(data || []));
  }, [user, dirVersion]);

  async function handleSendRecoveryOtp() {
    setFeedback(null);
    if (!phoneIsValid) {
      setFeedback({ type: 'error', text: 'Enter a valid Kenyan phone number (e.g., 0712345678 or +254712345678).' });
      return;
    }
    setSubmitting(true);
    const result = await sendPasswordReset(phone);
    setSubmitting(false);
    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
    } else {
      setAuthView('recovery-otp');
      setOtpCode('');
      setFeedback({ type: 'success', text: `6-digit recovery OTP sent via SMS to ${normalizedPhone}.` });
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFeedback(null);

    if (isPasswordRecovery || authView === 'set-password') {
      if (newPassword.length < 6) {
        setFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        setFeedback({ type: 'error', text: 'New passwords do not match.' });
        return;
      }
      setSubmitting(true);
      const res = await updatePassword(newPassword);
      setSubmitting(false);
      if (res.error) {
        setFeedback({ type: 'error', text: res.error.message });
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setAuthView('form');
      setMode('login');
      setFeedback({ type: 'success', text: 'Password updated! You are signed in to KYU CONNECT.' });
      return;
    }

    if (!phoneIsValid) {
      setFeedback({ type: 'error', text: 'Enter a valid Kenyan phone number (e.g., 0712345678 or +254712345678).' });
      return;
    }

    if (authView === 'forgot') {
      await handleSendRecoveryOtp();
      return;
    }

    if (authView === 'signup-otp') {
      if (otpCode.trim().length < 4) {
        setFeedback({ type: 'error', text: 'Enter the 6-digit SMS OTP code sent to your phone.' });
        return;
      }
      setSubmitting(true);
      const res = await verifySignupOtp(phone, otpCode);
      setSubmitting(false);
      if (res.error) {
        setFeedback({ type: 'error', text: res.error.message });
        return;
      }
      setOtpCode('');
      setAuthView('form');
      setFeedback({ type: 'success', text: 'Phone number verified! Welcome to KYU CONNECT.' });
      return;
    }

    if (authView === 'recovery-otp') {
      if (otpCode.trim().length < 4) {
        setFeedback({ type: 'error', text: 'Enter the 6-digit recovery OTP sent to your phone.' });
        return;
      }
      setSubmitting(true);
      const res = await verifyRecoveryOtp(phone, otpCode);
      setSubmitting(false);
      if (res.error) {
        setFeedback({ type: 'error', text: res.error.message });
        return;
      }
      setOtpCode('');
      setAuthView('set-password');
      setFeedback({ type: 'success', text: 'Phone verified! Enter your new password below.' });
      return;
    }

    setSubmitting(true);
    const result =
      mode === 'signup'
        ? await signUpStudent({ fullName, phone, password })
        : await signInStudent({ phone, password });
    setSubmitting(false);

    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
      return;
    }

    if (mode === 'signup') {
      if (result.data?.session) {
        setFeedback({ type: 'success', text: 'Account created and verified! Complete your student profile below.' });
      } else {
        setAuthView('signup-otp');
        setOtpCode('');
        setFeedback({
          type: 'success',
          text: `6-digit verification OTP sent via SMS to ${normalizedPhone}. Enter it below to activate your account.`,
        });
      }
    }
  }

  const showActiveSession = Boolean(user) && !isPasswordRecovery && authView !== 'set-password';

  return (
    <main className="relative min-h-screen bg-[#060813] text-slate-100 flex items-center justify-center py-8 px-4 sm:px-6 overflow-x-hidden">
      {!heroImgError && (
        <img
          src="/kyu-connect.jpeg"
          alt="Kirinyaga University Kilele Tuition Block"
          onError={() => setHeroImgError(true)}
          className="fixed inset-0 h-full w-full object-cover opacity-25 scale-105 pointer-events-none"
        />
      )}
      <div className="fixed inset-0 bg-gradient-to-b from-[#060813]/80 via-[#060813]/85 to-[#060813] pointer-events-none" />

      <div className="relative z-10 max-w-xl w-full rounded-2xl border border-purple-500/30 bg-[#0d1126]/95 backdrop-blur-md overflow-hidden shadow-2xl shadow-purple-950/50">
        <div className="relative h-28 w-full bg-gradient-to-r from-purple-900/80 via-[#15193b] to-pink-900/70 overflow-hidden">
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
            <MapPin className="h-3.5 w-3.5 text-pink-400" /> Kirinyaga University Campus Network
          </div>
        </div>

        <div className="p-6 sm:p-7 -mt-6 relative">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-600/30">
                <Sparkles className="h-6 w-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">KYU CONNECT</h1>
                <p className="text-xs uppercase tracking-widest text-pink-400">Meet. Connect. Explore.</p>
              </div>
            </div>


            {user && (
              <button
                type="button"
                onClick={() => {
                  clearPasswordRecovery();
                  setAuthView('form');
                  signOutStudent();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#070a18] px-3 py-1.5 text-xs text-slate-300 hover:border-pink-500/50 hover:text-white transition cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-purple-300">Checking campus session...</div>
          ) : showActiveSession ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#070a18] border border-emerald-500/30 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-xs">
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {profile?.role === 'admin'
                        ? 'KyU CONNECT Admin'
                        : profile?.is_kyu_verified
                        ? 'Verified KyU Student'
                        : 'Verified Campus Member'}
                    </span>
                  </div>
                  <p className="text-sm text-white font-medium mt-0.5">
                    {profile?.full_name || user.user_metadata?.full_name || 'KyU Student'}
                  </p>
                </div>
                <span className="text-[11px] font-mono text-purple-300">
                  {profile?.user_code ? `ID: ${profile.user_code}` : profile?.phone || 'Verified Phone'}
                </span>
              </div>

              <nav aria-label="Primary pages" className="rounded-2xl border border-slate-800/90 bg-[#070a18]/90 p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: 'feed', label: 'Feed', path: '/feed' },
                    { id: 'umalaya', label: 'Umalaya', path: '/umalaya' },
                    { id: 'directory', label: 'Directory', path: '/directory' },
                    { id: 'support', label: 'Support', path: '/support' },
                    { id: 'market', label: 'Market', path: '/market' },
                    { id: 'events', label: 'Events', path: '/events' },
                    { id: 'intros', label: 'Intros', path: '/intros' },
                    { id: 'profile', label: 'Profile', path: '/profile' },
                  ].map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <a
                        key={item.id}
                        href={item.path}
                        onClick={(e) => {
                          e.preventDefault();
                          setActiveTab(item.id);
                          window.history.pushState({}, '', item.path);
                        }}
                        aria-current={active ? 'page' : undefined}
                        className={`inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                            : 'bg-[#0c1126] text-slate-300 border border-slate-800 hover:border-purple-500/50 hover:text-white'
                        }`}
                      >
                        {item.label}
                      </a>
                    );
                  })}
                </div>
              </nav>

              {activeTab === 'feed' && <CampusFeed onReportUser={(member) => setReportingMember(member)} />}
              {activeTab === 'umalaya' && (
                <UmalayaHub
                  onProceedToIntro={(partnerId) => {
                    setSelectedIntroTarget(partnerId);
                    setActiveTab('intros');
                  }}
                  onReportUser={(member) => setReportingMember(member)}
                />
              )}
              {activeTab === 'directory' && (
                <div className="rounded-xl border border-slate-800 bg-[#070a18] p-4 text-xs text-slate-300 space-y-2">
                  <p className="font-semibold text-white">Campus Directory ({directoryMembers.length})</p>
                  {directoryMembers.map((m) => (
                    <div key={m.id} className="flex items-center justify-between border-t border-slate-800 pt-2">
                      <span>{m.full_name || m.username || m.user_code}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIntroTarget(m.id);
                          setActiveTab('intros');
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        Intro
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {activeTab === 'market' && <CampusMarketplaceHub />}
              {activeTab === 'support' && <SupportHub />}
              {activeTab === 'events' && <CampusEventsHub />}
              {activeTab === 'intros' && (
                <IntroductionsHub members={directoryMembers} preselectedTargetId={selectedIntroTarget} />
              )}
              {activeTab === 'profile' && (
                <ProfileSetup
                  onSaved={() => {
                    refreshProfile();
                    setDirVersion((v) => v + 1);
                  }}
                />
              )}
            </div>
          ) : (
            <>
              {!isPasswordRecovery && authView !== 'set-password' && (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#070a18] p-1 border border-slate-800 mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setAuthView('form');
                      setFeedback(null);
                    }}
                    className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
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
                      setAuthView('form');
                      setFeedback(null);
                    }}
                    className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      mode === 'login'
                        ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Student Login
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
                {mode === 'signup' && authView === 'form' && (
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

                {!isPasswordRecovery && authView !== 'set-password' && (
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Kenyan Phone Number (SMS OTP)</label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0712345678 or +254712345678"
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                    {phone.length > 0 && (
                      <p className={`text-[11px] mt-1 ${phoneIsValid ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {phoneIsValid
                          ? `SMS format ready: ${normalizedPhone}`
                          : 'Use a valid Safaricom/Airtel number (e.g., 07XXXXXXXX or 01XXXXXXXX)'}
                      </p>
                    )}
                  </div>
                )}

                {authView === 'form' && !isPasswordRecovery && (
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
                )}

                {(isPasswordRecovery || authView === 'set-password') && (
                  <div className="space-y-3 rounded-xl border border-purple-500/30 bg-[#070a18] p-3.5">
                    <p className="text-xs font-semibold text-purple-200">Set New Password</p>
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="New password (min 6 characters)"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-xs text-white focus:border-pink-500 focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      placeholder="Confirm new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-xs text-white focus:border-pink-500 focus:outline-none"
                    />
                  </div>
                )}

                {(authView === 'signup-otp' || authView === 'recovery-otp') && (
                  <div className="space-y-2.5 rounded-xl border border-purple-500/30 bg-[#070a18] p-3.5">
                    <label className="block text-xs font-semibold text-purple-200">
                      {authView === 'signup-otp' ? '6-Digit SMS Verification Code' : '6-Digit SMS Recovery Code'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Enter 6-digit OTP code"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-sm font-mono tracking-widest text-white focus:border-pink-500 focus:outline-none"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Sent to {normalizedPhone || 'your phone'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('form');
                          setOtpCode('');
                          setFeedback(null);
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        Back
                      </button>
                    </div>
                  </div>
                )}

                {!isPasswordRecovery && authView !== 'set-password' && (
                  <div className="flex items-center justify-between text-xs">
                    {mode === 'login' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView(authView === 'forgot' ? 'form' : 'forgot');
                          setFeedback(null);
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        {authView === 'forgot' ? 'Back to password sign in' : 'Forgot password? (SMS OTP)'}
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView(authView === 'signup-otp' ? 'form' : 'signup-otp');
                        setFeedback(null);
                      }}
                      className="text-purple-300 hover:underline cursor-pointer"
                    >
                      {authView === 'signup-otp' ? 'Back to registration' : 'Have an SMS OTP?'}
                    </button>
                  </div>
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
                    : isPasswordRecovery || authView === 'set-password'
                    ? 'Save New Password'
                    : authView === 'signup-otp'
                    ? 'Verify SMS OTP & Activate Account'
                    : authView === 'recovery-otp'
                    ? 'Verify Recovery OTP'
                    : authView === 'forgot'
                    ? 'Send 6-Digit Recovery OTP'
                    : mode === 'signup'
                    ? 'Send SMS OTP & Create Account'
                    : 'Sign In to KYU CONNECT'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {reportingMember && (
        <SafetyReportModal
          targetMember={reportingMember}
          onClose={() => setReportingMember(null)}
        />
      )}
    </main>
  );
}