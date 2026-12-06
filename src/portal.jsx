import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  MapPin,
  Lock,
  Mail,
  User,
  LogOut,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import CampusEventsHub from './components/CampusEventsHub';
import CampusMarketplaceHub from './components/CampusMarketplaceHub';
import SupportHub from './components/SupportHub';
import { useAuth, isValidEmail } from './context/AuthContext';
import { supabase } from './lib/supabase';
import ProfileSetup from './components/ProfileSetup';
import IntroductionsHub from './components/IntroductionsHub';
import SafetyReportModal from './components/SafetyReportModal';
import CampusFeed from './components/CampusFeed';
import UmalayaHub from './components/UmalayaHub';
import { AdminDashboard } from './components/AdminDashboard';

const PATH_TO_TAB = {
  '/': 'feed',
  '/feed': 'feed',
  '/umalaya': 'umalaya',
  '/directory': 'directory',
  '/support': 'support',
  '/market': 'market',
  '/events': 'events',
  '/intros': 'intros',
  '/profile': 'profile',
  '/admin': 'admin',
};

function getTabFromPath(pathname = '/') {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  return PATH_TO_TAB[clean] || 'feed';
}

export function AuthPortal() {
  const {
    user,
    profile,
    signUpStudent,
    signInStudent,
    sendPasswordReset,
    updatePassword,
    isPasswordRecovery,
    signOutStudent,
    refreshProfile,
  } = useAuth();

  const [mode, setMode] = useState('signup');
  const [activeTab, setActiveTab] = useState(() =>
    typeof window !== 'undefined' ? getTabFromPath(window.location.pathname) : 'feed'
  );
  const [directoryMembers, setDirectoryMembers] = useState([]);
  const [selectedIntroTarget, setSelectedIntroTarget] = useState('');
  const [reportingMember, setReportingMember] = useState(null);
  const [dirVersion, setDirVersion] = useState(0);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [authView, setAuthView] = useState('form');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [heroImgError, setHeroImgError] = useState(false);

  const normalizedEmail = email.trim().toLowerCase();
  const emailIsValid = isValidEmail(normalizedEmail);
  const isAdmin = profile?.role === 'admin';

  useEffect(() => {
    const handlePopState = () => {
      setActiveTab(getTabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigateToTab(tabId, path) {
    setActiveTab(tabId);
    if (path && typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
  }

  useEffect(() => {
    if (!supabase || !user) return;
    supabase
      .from('profiles')
      .select('id, user_code, username, full_name, course, year_of_study, school_faculty')
      .neq('id', user.id)
      .then(({ data }) => setDirectoryMembers(data || []));
  }, [user, dirVersion]);

  async function handleSendPasswordReset() {
    setFeedback(null);
    if (!emailIsValid) {
      setFeedback({ type: 'error', text: 'Enter a valid email address.' });
      return;
    }
    setSubmitting(true);
    const result = await sendPasswordReset(normalizedEmail);
    setSubmitting(false);
    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
    } else {
      setFeedback({
        type: 'success',
        text: `Password reset link sent to ${normalizedEmail}. Check your inbox.`,
      });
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

    if (!emailIsValid) {
      setFeedback({ type: 'error', text: 'Enter a valid email address (any email domain is allowed).' });
      return;
    }

    if (authView === 'forgot') {
      await handleSendPasswordReset();
      return;
    }

    setSubmitting(true);
    const result =
      mode === 'signup'
        ? await signUpStudent({ fullName, email: normalizedEmail, password })
        : await signInStudent({ email: normalizedEmail, password });
    setSubmitting(false);

    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
      return;
    }

    if (mode === 'signup') {
      if (result.data?.session) {
        setFeedback({
          type: 'success',
          text: 'Account created! Complete your campus profile below.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Account registered for ${normalizedEmail}. If email confirmation is enabled in Supabase, check your inbox, or switch to Sign In.`,
        });
      }
    }
  }

  const showActiveSession = Boolean(user) && !isPasswordRecovery && authView !== 'set-password';

  const navItems = [
    { id: 'feed', label: 'Feed', path: '/feed' },
    { id: 'umalaya', label: 'Umalaya', path: '/umalaya' },
    { id: 'directory', label: 'Directory', path: '/directory' },
    { id: 'support', label: 'Support', path: '/support' },
    { id: 'market', label: 'Market', path: '/market' },
    { id: 'events', label: 'Events', path: '/events' },
    { id: 'intros', label: 'Intros', path: '/intros' },
    { id: 'profile', label: 'Profile', path: '/profile' },
    ...(isAdmin ? [{ id: 'admin', label: 'Admin', path: '/admin' }] : []),
  ];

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

      <div className="relative z-10 max-w-xl w-full rounded-2xl border border-purple-500/30 bg-[#0d1126]/95 backdrop-blur-md overflow-hidden shadow-2xl">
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
              <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-600/30 shrink-0">
                <Sparkles className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white">KYU CONNECT</h1>
                <p className="text-xs text-slate-400">Campus community, feed, intros &amp; more</p>
              </div>
            </div>

            {user && (
              <button
                type="button"
                onClick={signOutStudent}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#070a18] px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:border-slate-500 transition cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            )}
          </div>

          {showActiveSession ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#070a18] border border-emerald-500/30 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-xs">
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {isAdmin
                        ? 'KyU CONNECT Admin'
                        : profile?.is_kyu_verified
                        ? 'Verified KyU Student'
                        : 'Campus Member'}
                    </span>
                  </div>
                  <p className="text-sm text-white font-medium mt-0.5">
                    {profile?.full_name || user.user_metadata?.full_name || 'Campus Member'}
                  </p>
                </div>
                <span className="text-[11px] font-mono text-purple-300 truncate max-w-[180px]">
                  {profile?.user_code ? `ID: ${profile.user_code}` : user.email || ''}
                </span>
              </div>

              <nav aria-label="Primary pages" className="rounded-2xl border border-slate-800/90 bg-[#070a18]/90 p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {navItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <a
                        key={item.id}
                        href={item.path}
                        onClick={(e) => {
                          e.preventDefault();
                          navigateToTab(item.id, item.path);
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
                    navigateToTab('intros', '/intros');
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
                          navigateToTab('intros', '/intros');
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
              {activeTab === 'admin' && (
                <AdminDashboard
                  currentUser={user}
                  profile={profile}
                  onBackToFeed={() => navigateToTab('feed', '/feed')}
                />
              )}
            </div>
          ) : activeTab === 'admin' ? (
            <AdminDashboard
              currentUser={user}
              profile={profile}
              onBackToFeed={() => navigateToTab('feed', '/feed')}
            />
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
                    Member Login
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
                    <label className="block text-xs text-slate-300 mb-1">Email Address</label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                    {email.length > 0 && !emailIsValid && (
                      <p className="text-[11px] mt-1 text-amber-400">
                        Enter a valid email address (any email provider is allowed).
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
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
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

                {!isPasswordRecovery && authView !== 'set-password' && mode === 'login' && (
                  <div className="flex items-center justify-end text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView(authView === 'forgot' ? 'form' : 'forgot');
                        setFeedback(null);
                      }}
                      className="text-pink-400 hover:underline cursor-pointer"
                    >
                      {authView === 'forgot' ? 'Back to password sign in' : 'Forgot password?'}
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
                    : authView === 'forgot'
                    ? 'Send Password Reset Link'
                    : mode === 'signup'
                    ? 'Create Account with Email'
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
