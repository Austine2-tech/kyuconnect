import { Fragment, Suspense, lazy, useEffect, useState } from 'react';
import {
  ShieldCheck,
  MapPin,
  LayoutDashboard,
  ChevronDown,
  Lock,
  Mail,
  User,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Home,
  Store,
  Flame,
  Bell,
} from 'lucide-react';
import { useAuth, isValidEmail } from './context/AuthContext';
import { supabase } from './lib/supabase';
import SafetyReportModal from './components/SafetyReportModal';
import PullToRefresh from './components/PullToRefresh';
import Loading from './components/Loading';
import TermsDialog from './components/TermsDialog';
import Welcome from './components/Welcome';
import { TERMS_VERSION } from './lib/terms';

// Each module is downloaded the first time it is opened, which keeps the first load small.
const CampusEventsHub = lazy(() => import('./components/CampusEventsHub'));
const CampusMarketplaceHub = lazy(() => import('./components/CampusMarketplaceHub'));
const SupportHub = lazy(() => import('./components/SupportHub'));
const ProfileSetup = lazy(() => import('./components/ProfileSetup'));
const CampusFeed = lazy(() => import('./components/CampusFeed'));
const UmalayaHub = lazy(() => import('./components/UmalayaHub'));
const LostAndFoundHub = lazy(() => import('./components/LostAndFoundHub'));
const ConfessionHub = lazy(() => import('./components/ConfessionHub'));
const HiringHub = lazy(() => import('./components/HiringHub'));
const PublicProfileView = lazy(() => import('./components/PublicProfileView'));
const DirectMessagesHub = lazy(() => import('./components/DirectMessagesHub'));
const NotificationCenter = lazy(() => import('./components/NotificationCenter'));
const AdminConsole = lazy(() => import('./components/AdminConsole'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));

// Each module gets a solid, clearly visible colour (`bg`) so you can tell where you are at a glance.
// `a`/`b` are accent tints (r g b) for the highlight over it. Cards stay dark so text stays readable.
const TAB_THEMES = {
  feed: { a: '168 85 247', b: '236 72 153', bg: '#05060c' },          // purple + pink: the social heartbeat
  market: { a: '16 185 129', b: '245 158 11', bg: '#05060c' },        // emerald + amber: money and trade
  umalaya: { a: '244 63 94', b: '217 70 239', bg: '#05060c' },        // rose + magenta: romance
  directory: { a: '56 189 248', b: '99 102 241', bg: '#05060c' },     // sky + indigo: people
  messages: { a: '99 102 241', b: '34 211 238', bg: '#05060c' },      // indigo + cyan: conversation
  events: { a: '249 115 22', b: '217 70 239', bg: '#05060c' },        // orange + fuchsia: party
  'lost-found': { a: '20 184 166', b: '234 179 8', bg: '#05060c' },   // teal + gold: found treasure
  confessions: { a: '124 58 237', b: '67 56 202', bg: '#05060c' },    // deep violet + midnight indigo: secrets
  hiring: { a: '59 130 246', b: '14 165 233', bg: '#05060c' },        // professional blues
  support: { a: '45 212 191', b: '56 189 248', bg: '#05060c' },       // calm teal: help
  notifications: { a: '250 204 21', b: '249 115 22', bg: '#05060c' }, // alert gold
  profile: { a: '168 85 247', b: '56 189 248', bg: '#05060c' },       // purple + sky: you
  'member-profile': { a: '168 85 247', b: '56 189 248', bg: '#05060c' },
  admin: { a: '148 163 184', b: '239 68 68', bg: '#05060c' },         // steel + red: control room
};
const DEFAULT_THEME = TAB_THEMES.feed;

const PATH_TO_TAB = {
  '/': 'feed',
  '/feed': 'feed',
  '/umalaya': 'umalaya',
  '/directory': 'directory',
  '/support': 'support',
  '/market': 'market',
  '/events': 'events',
  '/intros': 'umalaya', // old links to the removed Intros module
  '/profile': 'profile',
  '/messages': 'messages',
  '/admin': 'admin',
  '/lost-and-found': 'lost-found',
  '/confessions': 'confessions',
  '/hiring': 'hiring',
  '/notifications': 'notifications',
};

function getTabFromPath(pathname = '/') {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  if (/^\/members\/KYU-[A-Z0-9]{6,12}$/i.test(clean)) return 'member-profile';
  return PATH_TO_TAB[clean] || 'feed';
}

export function AuthPortal() {
  const {
    user,
    profile,
    sendEmailOtp,
    verifySignupOtpAndRegister,
    verifyRecoveryOtpAndReset,
    signInStudent,
    updatePassword,
    isPasswordRecovery,
    signOutStudent,
    refreshProfile,
  } = useAuth();

  const [mode, setMode] = useState('signup');
  const [activeTab, setActiveTab] = useState(() =>
    typeof window !== 'undefined' ? getTabFromPath(window.location.pathname) : 'feed'
  );
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [latestUpdateAt, setLatestUpdateAt] = useState('');
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [liveUpdate, setLiveUpdate] = useState(null);
  const [seenUpdateAt, setSeenUpdateAt] = useState(() => {
    try {
      return window.localStorage.getItem('kyu_updates_seen') || '';
    } catch {
      return '';
    }
  });
  const [directoryMembers, setDirectoryMembers] = useState([]);
  const [directoryError, setDirectoryError] = useState('');
  const [selectedProfileCode, setSelectedProfileCode] = useState(() => {
    const match = typeof window !== 'undefined'
      ? window.location.pathname.match(/^\/members\/(KYU-[A-Z0-9]{6,12})$/i)
      : null;
    return match?.[1]?.toUpperCase() || '';
  });
  const [selectedMessageDraft, setSelectedMessageDraft] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedMessageTarget, setSelectedMessageTarget] = useState(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('to') || ''
      : ''
  );
  const [reportingMember, setReportingMember] = useState(null);
  const [dirVersion, setDirVersion] = useState(0);

  const [fullName, setFullName] = useState('');
  const [showTerms, setShowTerms] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [welcomeName, setWelcomeName] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpRequestId, setOtpRequestId] = useState('');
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
      setDashboardOpen(false);
      const profileMatch = window.location.pathname.match(/^\/members\/(KYU-[A-Z0-9]{6,12})$/i);
      setSelectedProfileCode(profileMatch?.[1]?.toUpperCase() || '');
      setSelectedMessageTarget(new URLSearchParams(window.location.search).get('to') || '');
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

  // Newest admin announcement, so the bell can show an unread dot.
  useEffect(() => {
    if (!supabase || !user) return;
    supabase
      .from('campus_announcements')
      .select('created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => setLatestUpdateAt(data?.[0]?.created_at || ''));
  }, [user, activeTab]);

  // Unread private-message count (direct chats), refreshed every 30 seconds.
  useEffect(() => {
    if (!supabase || !user) return undefined;
    let active = true;
    function refresh() {
      supabase.rpc('get_unread_message_counts').then(({ data }) => {
        if (!active) return;
        const direct = (data || []).find((row) => row.context === 'direct');
        setUnreadMessages(Number(direct?.unread || 0));
      });
    }
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user, activeTab]);

  // Live alert the moment an admin publishes an update (in-app banner, plus a device
  // notification if the member allowed them in Notifications).
  useEffect(() => {
    if (!supabase || !user) return undefined;
    const channel = supabase
      .channel('campus-announcements-live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'campus_announcements' },
        (payload) => {
          const row = payload.new || {};
          setLatestUpdateAt(row.created_at || new Date().toISOString());
          if (row.author_id === user.id) return;
          setLiveUpdate({ title: row.title || 'New campus update', message: row.message || '' });
          try {
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              new Notification(row.title || 'KYU CONNECT update', { body: String(row.message || '').slice(0, 140) });
            }
          } catch {
            // Device notifications are optional.
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  useEffect(() => { if (activeTab === 'notifications' && latestUpdateAt) { setSeenUpdateAt(latestUpdateAt); try { window.localStorage.setItem('kyu_updates_seen', latestUpdateAt); } catch { /* ignore */ } } }, [activeTab, latestUpdateAt]); function markUpdatesSeen() {
    if (!latestUpdateAt) return;
    setSeenUpdateAt(latestUpdateAt);
    try {
      window.localStorage.setItem('kyu_updates_seen', latestUpdateAt);
    } catch {
      // Unread marker is a convenience only.
    }
  }
  const hasUnreadUpdate = Boolean(latestUpdateAt) && latestUpdateAt > seenUpdateAt && activeTab !== 'notifications';

  useEffect(() => {
    if (!supabase || !user) return;
    supabase
      .from('profiles')
      .select('id, user_code, full_name, course, year_of_study, school_faculty, is_kyu_verified')
      .neq('id', user.id)
      .order('user_code')
      .then(({ data, error }) => {
        if (error) {
          setDirectoryMembers([]);
          setDirectoryError(error.message || 'Could not load the member directory.');
          return;
        }
        setDirectoryError('');
        setDirectoryMembers(data || []);
      });
  }, [user, dirVersion]);

  function navigateToMember(userCode) {
    const normalizedCode = String(userCode || '').trim().toUpperCase();
    if (!/^KYU-[A-Z0-9]{6,12}$/.test(normalizedCode)) return;
    setSelectedProfileCode(normalizedCode);
    navigateToTab('member-profile', `/members/${normalizedCode}`);
  }

  function openMessage(userCode, draftText = '') {
    const normalizedCode = String(userCode || '').trim().toUpperCase();
    setSelectedMessageDraft(typeof draftText === 'string' ? draftText : '');
    setSelectedMessageTarget(normalizedCode);
    navigateToTab('messages', `/messages?to=${encodeURIComponent(normalizedCode)}`);
  }

  async function requestSignupCode() {
    setSubmitting(true);
    const result = await sendEmailOtp({ email: normalizedEmail, purpose: 'signup' });
    setSubmitting(false);
    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
      return;
    }
    if (!result.data?.requestId) {
      setFeedback({ type: 'error', text: 'Could not track the verification code. Please request a new one.' });
      return;
    }
    setOtpCode('');
    setOtpRequestId(result.data.requestId);
    setAuthView('signup-otp');
    setFeedback({
      type: 'success',
      text:
        result.data?.message ||
        `A 6-digit verification code was sent to ${normalizedEmail}. Enter it below to activate your account.`,
    });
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
      setMode('login'); setPassword(''); setOtpCode(''); setOtpRequestId(''); setPassword(''); setNewPassword(''); setConfirmPassword('');
      setFeedback({ type: 'success', text: 'Password updated! You are signed in to KYU CONNECT.' });
      return;
    }

    if (!emailIsValid) {
      setFeedback({ type: 'error', text: 'Enter a valid email address (any email provider is allowed).' });
      return;
    }

    // Step 1 of forgot password: send 6-digit recovery OTP via Nodemailer
    if (authView === 'forgot') {
      setSubmitting(true);
      const result = await sendEmailOtp({ email: normalizedEmail, purpose: 'recovery' });
      setSubmitting(false);
      if (result.error) {
        setFeedback({ type: 'error', text: result.error.message });
        return;
      }
      if (!result.data?.requestId) {
        setFeedback({ type: 'error', text: 'Could not track the recovery code. Please request a new one.' });
        return;
      }
      setOtpCode('');
      setOtpRequestId(result.data.requestId);
      setNewPassword('');
      setConfirmPassword('');
      setAuthView('recovery-otp');
      setFeedback({
        type: 'success',
        text: `6-digit recovery code sent to ${normalizedEmail}. Enter it below with your new password.`,
      });
      return;
    }

    // Step 2 of forgot password: verify OTP and reset password
    if (authView === 'recovery-otp') {
      if (!/^\d{6}$/.test(otpCode.trim())) {
        setFeedback({ type: 'error', text: 'Enter the 6-digit recovery code sent to your email.' });
        return;
      }
      if (newPassword.length < 6) {
        setFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        setFeedback({ type: 'error', text: 'New passwords do not match.' });
        return;
      }
      setSubmitting(true);
      const res = await verifyRecoveryOtpAndReset({
        email: normalizedEmail,
        code: otpCode,
        newPassword,
        otpRequestId,
      });
      setSubmitting(false);
      if (res.error) {
        setFeedback({ type: 'error', text: res.error.message });
        return;
      }
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
      setPassword('');
      setOtpRequestId(''); setPassword('');
      setAuthView('form');
      setMode('login'); setPassword(''); setOtpCode(''); setOtpRequestId(''); setPassword(''); setNewPassword(''); setConfirmPassword('');
      setFeedback({
        type: 'success',
        text: 'Password reset! Sign in with your email and new password.',
      });
      return;
    }

    // Step 2 of sign up: verify OTP and create confirmed account
    if (mode === 'signup' && authView === 'signup-otp') {
      if (!/^\d{6}$/.test(otpCode.trim())) {
        setFeedback({ type: 'error', text: 'Enter the 6-digit verification code sent to your email.' });
        return;
      }
      setSubmitting(true);
      const res = await verifySignupOtpAndRegister({
        fullName,
        email: normalizedEmail,
        password,
        code: otpCode,
        otpRequestId,
        termsVersion: termsAccepted ? TERMS_VERSION : '',
      });
      setSubmitting(false);
      if (res.error) {
        setFeedback({ type: 'error', text: res.error.message });
        return;
      }
      setOtpCode('');
      setOtpRequestId(''); setPassword('');
      setAuthView('form');
      setWelcomeName(fullName.trim().split(/\s+/)[0] || '');
      if (res.data?.session) {
        setFeedback({
          type: 'success',
          text: 'Email verified and account created! Complete your campus profile below.',
        });
      } else {
        setMode('login'); setPassword(''); setOtpCode(''); setOtpRequestId(''); setPassword(''); setNewPassword(''); setConfirmPassword('');
        setFeedback({
          type: 'success',
          text: 'Email verified and account created! Sign in with your email and password.',
        });
      }
      return;
    }

    // Step 1 of sign up: send 6-digit verification OTP via Nodemailer
    if (mode === 'signup') {
      if (password.length < 6) {
        setFeedback({ type: 'error', text: 'Password must be at least 6 characters.' });
        return;
      }
      if (!termsAccepted) {
        setShowTerms(true);
        return;
      }
      await requestSignupCode();
      return;
    }

    // Standard email + password sign in
    setSubmitting(true);
    const result = await signInStudent({ email: normalizedEmail, password }); if (!result.error) setPassword('');
    setSubmitting(false);

    if (result.error) {
      setFeedback({ type: 'error', text: result.error.message });
    }
  }

  const showActiveSession = Boolean(user) && !isPasswordRecovery && authView !== 'set-password';
  const theme = TAB_THEMES[activeTab] || DEFAULT_THEME;

  // Pinned in the bottom bar (Home, Market, Umalaya, Profile) and the top bell (Notifications),
  // so they are left out of the Dashboard menu. To swap the 3rd bottom tab, change 'umalaya' below.
  const bottomNavItems = [
    { id: 'feed', label: 'Home', path: '/', Icon: Home },
    { id: 'market', label: 'Market', path: '/market', Icon: Store },
    { id: 'umalaya', label: 'Umalaya', path: '/umalaya', Icon: Flame },
    { id: 'profile', label: 'Profile', path: '/profile', Icon: User },
  ];
  const pinnedTabIds = new Set([...bottomNavItems.map((item) => item.id), 'notifications']);
  const allNavItems = [
    { id: 'umalaya', label: 'Umalaya', path: '/umalaya' },
    { id: 'directory', label: 'Directory', path: '/directory' },
    { id: 'support', label: 'Support', path: '/support' },
    { id: 'market', label: 'Market', path: '/market' },
    { id: 'events', label: 'Events', path: '/events' },
    { id: 'profile', label: 'Profile', path: '/profile' },
    { id: 'messages', label: 'Messages', path: '/messages' },
    { id: 'lost-found', label: 'Lost & Found', path: '/lost-and-found' },
    { id: 'confessions', label: 'Confessions', path: '/confessions' },
    { id: 'hiring', label: 'Hiring', path: '/hiring' },
    { id: 'notifications', label: 'Notifications', path: '/notifications' },
    ...(isAdmin ? [{ id: 'admin', label: 'Admin', path: '/admin' }] : []),
  ];
  const navItems = allNavItems.filter((item) => !pinnedTabIds.has(item.id));

  return (
    <main
      className={`relative min-h-screen bg-[#060813] text-slate-100 overflow-x-clip ${
        showActiveSession
          ? 'w-full'
          : 'flex items-center justify-center py-8 px-4 sm:px-6'
      }`}
    >
      {liveUpdate && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-3 top-3 z-[60] mx-auto max-w-md rounded-2xl border border-amber-400/60 bg-[#1b1530] p-3 shadow-2xl"
        >
          <p className="pr-6 text-sm font-bold text-white">{liveUpdate.title}</p>
          {liveUpdate.message && (
            <p className="mt-0.5 line-clamp-2 text-xs text-slate-300">{liveUpdate.message}</p>
          )}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                markUpdatesSeen();
                setLiveUpdate(null);
                navigateToTab('notifications', '/notifications');
              }}
              className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black cursor-pointer"
            >
              Read update
            </button>
            <button
              type="button"
              onClick={() => setLiveUpdate(null)}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {!heroImgError && (
        <img
          src="/kyu-connect.jpeg"
          alt="Kirinyaga University Kilele Tuition Block"
          onError={() => setHeroImgError(true)}
          className="fixed inset-0 h-full w-full object-cover opacity-25 scale-105 pointer-events-none"
        />
      )}
      <div className="fixed inset-0 bg-gradient-to-b from-[#060813]/80 via-[#060813]/85 to-[#060813] pointer-events-none" />
      {showActiveSession && (
        <div
          key={activeTab}
          aria-hidden="true"
          className="kyu-theme-glow fixed inset-0 pointer-events-none"
          style={{
            background: activeTab === 'umalaya'
              ? `linear-gradient(rgba(5,6,12,0.80), rgba(5,6,12,0.90)), url(/umalaya-couples.svg) center / cover no-repeat, ${theme.bg}`
              : theme.bg,
          }}
        />
      )}

      <div
        className={`relative z-10 w-full ${
          showActiveSession
            ? 'min-h-screen overflow-visible bg-transparent'
            : 'overflow-hidden max-w-xl rounded-2xl border border-purple-500/30 bg-[#0d1126]/95 backdrop-blur-md shadow-2xl'
        }`}
      >
        <div
          className={`relative w-full overflow-hidden ${
            showActiveSession
              ? 'h-16 border-b border-slate-800 bg-[#0d1126]'
              : 'h-28 bg-gradient-to-r from-purple-900/80 via-[#15193b] to-pink-900/70'
          }`}
        >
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

        <div
          className={
            showActiveSession
              ? 'relative mx-auto max-w-7xl p-4 sm:p-6 lg:p-8'
              : 'p-6 sm:p-7 -mt-6 relative'
          }
        >
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-600/30 shrink-0">
                <img
                  src="/kyuconnectprofile.jpg"
                  alt=""
                  className="h-full w-full rounded-xl object-cover"
                />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white">KYU CONNECT</h1>
                <p className="text-xs text-slate-400">Campus community, market, events &amp; more</p>
              </div>
            </div>

            {user && (
              <div className="flex items-center gap-2">
                {showActiveSession && (
                  <a
                    href="/notifications"
                    onClick={(e) => {
                      e.preventDefault();
                      markUpdatesSeen();
                      navigateToTab('notifications', '/notifications');
                    }}
                    aria-label={hasUnreadUpdate ? 'Notifications, new update' : 'Notifications'}
                    aria-current={activeTab === 'notifications' ? 'page' : undefined}
                    className={`relative inline-flex h-11 w-11 items-center justify-center rounded-xl border-2 transition cursor-pointer ${
                      activeTab === 'notifications'
                        ? 'border-transparent bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                        : 'border-amber-400/70 bg-[#1b1530] text-amber-200 hover:text-white hover:border-amber-300'
                    }`}
                  >
                    <Bell className="h-5 w-5" />
                    {hasUnreadUpdate && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[#0d1126] bg-pink-500"
                      />
                    )}
                  </a>
                )}
                <button
                  type="button"
                  onClick={signOutStudent}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#070a18] px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:border-slate-500 transition cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </button>
              </div>
            )}
          </div>

          {showActiveSession && profile?.is_suspended ? (
            <Suspense fallback={<Loading />}>
              <p role="alert" className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
                Your account is suspended. You can contact Support below to appeal.
              </p>
              <SupportHub />
            </Suspense>
          ) : showActiveSession && isAdmin ? (
            <Suspense fallback={<Loading />}>
              <AdminConsole currentUser={user} profile={profile} />
            </Suspense>
          ) : showActiveSession ? (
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
                    {profile?.user_code || 'Campus Member'}
                  </p>
                </div>
                <span className="text-[11px] font-mono text-purple-300 truncate max-w-[180px]">
                  {profile?.user_code ? `ID: ${profile.user_code}` : ''}
                </span>
              </div>

              <div className="relative flex items-center gap-2">
                <button
                  type="button"
                  aria-expanded={dashboardOpen}
                  aria-controls="dashboard-module-menu"
                  onClick={() => setDashboardOpen((open) => !open)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-purple-500/60 hover:text-white cursor-pointer"
                >
                  <LayoutDashboard className="h-4 w-4 text-purple-300" />
                  Dashboard
                  {unreadMessages > 0 && (
                    <span
                      aria-label={`${unreadMessages > 99 ? '99+' : unreadMessages} unread messages`}
                      className="rounded-full bg-pink-500 px-1.5 py-0.5 text-[10px] font-bold text-white"
                    >
                      {unreadMessages > 99 ? '99+' : unreadMessages}
                    </span>
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      dashboardOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {dashboardOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close dashboard menu"
                      onClick={() => setDashboardOpen(false)}
                      className="fixed inset-0 z-20 cursor-default bg-black/40"
                    />
                    <nav
                      id="dashboard-module-menu"
                      aria-label="Dashboard modules"
                      className="absolute left-0 top-full z-30 mt-2 max-h-[calc(100dvh-12rem)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[#272E56] bg-[#0A0D1F] p-3 shadow-2xl sm:max-h-[70vh]"
                    >
                      <h2 className="px-2 pb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Choose a module
                      </h2>
                      <div className="grid grid-cols-2 gap-2">
                        {navItems.map((item) => {
                          const active = activeTab === item.id;
                          const tint = (TAB_THEMES[item.id] || DEFAULT_THEME).a;
                          return (
                            <a
                              key={item.id}
                              href={item.path}
                              onClick={(e) => {
                                e.preventDefault();
                                if (item.id === 'messages') setSelectedMessageTarget('');
                                navigateToTab(item.id, item.path);
                                setDashboardOpen(false);
                              }}
                              aria-current={active ? 'page' : undefined}
                              style={active ? { borderColor: `rgb(${tint} / 0.7)`, background: `rgb(${tint} / 0.18)` } : undefined}
                              className={`flex min-h-[64px] flex-col justify-between rounded-2xl border px-3 py-2.5 text-xs font-bold leading-tight transition cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 ${
                                active
                                  ? 'text-white'
                                  : 'border-[#272E56] bg-[#141936] text-slate-200 hover:bg-[#1B2145] hover:text-white'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-5 w-5 rounded-lg border"
                                style={{ background: `rgb(${tint} / 0.22)`, borderColor: `rgb(${tint} / 0.5)` }}
                              />
                              <span className="flex items-center gap-1.5">
                                {item.label}
                                {item.id === 'messages' && unreadMessages > 0 && (
                                  <span className="rounded-full bg-pink-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                    {unreadMessages > 99 ? '99+' : unreadMessages}
                                  </span>
                                )}
                              </span>
                            </a>
                          );
                        })}
                      </div>
                    </nav>
                  </>
                )}
              </div>

              <PullToRefresh onRefresh={() => setRefreshKey((value) => value + 1)} />
              <Suspense fallback={<Loading />}>
              <Fragment key={refreshKey}>
              {activeTab === 'feed' && (
                <CampusFeed
                  onMessageMember={openMessage}
                  onReportUser={setReportingMember}
                  onOpenProfile={navigateToMember}
                />
              )}
              {activeTab === 'umalaya' && (
                <UmalayaHub onReportUser={setReportingMember} />
              )}
              {activeTab === 'directory' && (
                <div className="space-y-2 rounded-xl border border-slate-800 bg-[#070a18] p-4 text-xs text-slate-300">
                  <p className="font-semibold text-white">Campus Directory ({directoryMembers.length})</p>
                  {directoryError && <p role="alert" className="text-rose-300">{directoryError}</p>}
                  {!directoryError && directoryMembers.length === 0 && (
                    <p className="text-slate-400">No other member profiles are available yet.</p>
                  )}
                  {directoryMembers.map((member) => (
                    <div key={member.id} className="flex items-center justify-between gap-3 border-t border-slate-800 pt-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => navigateToMember(member.user_code)}
                          className="font-semibold text-purple-200 hover:text-white"
                        >
                          {member.full_name || member.user_code}
                        </button>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {member.course || 'KyU member'}
                          {member.year_of_study ? ` · Year ${member.year_of_study}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => navigateToMember(member.user_code)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-purple-500/60"
                        >
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => openMessage(member.user_code)}
                          className="rounded-lg bg-purple-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-purple-600"
                        >
                          Message
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {activeTab === 'member-profile' && (
                <PublicProfileView
                  key={selectedProfileCode}
                  userCode={selectedProfileCode}
                  ownUserCode={profile?.user_code}
                  onMessage={openMessage}
                />
              )}
              {activeTab === 'messages' && (
                <DirectMessagesHub
                  key={`${selectedMessageTarget}:${selectedMessageDraft}`}
                  initialPartnerCode={selectedMessageTarget}
                  initialDraft={selectedMessageDraft}
                />
              )}
              {activeTab === 'market' && <CampusMarketplaceHub onMessageMember={openMessage} />}
              {activeTab === 'support' && <SupportHub />}
              {activeTab === 'events' && <CampusEventsHub onMessageMember={openMessage} onOpenProfile={navigateToMember} />}
              {activeTab === 'lost-found' && <LostAndFoundHub />}
              {activeTab === 'confessions' && <ConfessionHub />}
              {activeTab === 'hiring' && <HiringHub onMessageMember={openMessage} />}
              {activeTab === 'notifications' && <NotificationCenter />}
              {activeTab === 'profile' && (
                <ProfileSetup
                  key={profile?.id || 'profile-loading'}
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
              </Fragment>
              </Suspense>
              <div aria-hidden="true" className="h-20" />
              <nav
                aria-label="Main navigation"
                className="fixed inset-x-0 bottom-0 z-40 border-t border-[#1E2447] bg-[#0F1330]/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
              >
                <div className="mx-auto grid max-w-xl grid-cols-4">
                  {bottomNavItems.map(({ id, label, path, Icon }) => {
                    const active = activeTab === id;
                    return (
                      <a
                        key={id}
                        href={path}
                        onClick={(e) => {
                          e.preventDefault();
                          setDashboardOpen(false);
                          navigateToTab(id, path);
                        }}
                        aria-current={active ? 'page' : undefined}
                        style={active ? { color: `rgb(${(TAB_THEMES[id] || DEFAULT_THEME).a})` } : undefined}
                        className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 ${
                          active ? 'font-bold' : 'text-[#9099BF] hover:text-white'
                        }`}
                      >
                        <Icon
                          className="h-6 w-6"
                          strokeWidth={1.75}
                          style={active ? { filter: `drop-shadow(0 0 6px rgb(${(TAB_THEMES[id] || DEFAULT_THEME).a} / 0.7))` } : undefined}
                        />
                        {label}
                      </a>
                    );
                  })}
                </div>
              </nav>
            </div>
          ) : activeTab === 'admin' ? (
            <Suspense fallback={<Loading />}>
              <AdminDashboard
                currentUser={user}
                profile={profile}
                onBackToFeed={() => navigateToTab('feed', '/feed')}
              />
            </Suspense>
          ) : (
            <>
              {!isPasswordRecovery &&
                authView !== 'set-password' &&
                authView !== 'signup-otp' &&
                authView !== 'recovery-otp' && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#070a18] p-1 border border-slate-800 mb-5">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup'); setPassword(''); setOtpCode(''); setOtpRequestId(''); setPassword(''); setNewPassword(''); setConfirmPassword('');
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
                        setMode('login'); setPassword(''); setOtpCode(''); setOtpRequestId(''); setPassword(''); setNewPassword(''); setConfirmPassword('');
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
                        name="name" autoComplete="name" placeholder="e.g., Wanjiku Mwangi"
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {!isPasswordRecovery &&
                  authView !== 'set-password' &&
                  authView !== 'signup-otp' &&
                  authView !== 'recovery-otp' && (
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Email Address</label>
                      <div className="relative">
                        <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          name="email" autoComplete="email" placeholder="you@example.com"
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

                {mode === 'signup' && authView === 'form' && (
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
                        name="new-password" autoComplete="new-password" placeholder="At least 6 characters"
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {mode === 'login' && authView === 'form' && (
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
                        name="current-password" autoComplete="current-password" placeholder="Your password"
                        className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2.5 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {authView === 'signup-otp' && (
                  <div className="space-y-2.5 rounded-xl border border-purple-500/30 bg-[#070a18] p-3.5">
                    <label className="block text-xs font-semibold text-purple-200">
                      6-Digit Email Verification Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Enter 6-digit OTP"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-sm font-mono tracking-widest text-white focus:border-pink-500 focus:outline-none"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Sent to {normalizedEmail}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('form');
                          setOtpCode('');
                          setOtpRequestId(''); setPassword('');
                          setFeedback(null);
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        Change details
                      </button>
                    </div>
                  </div>
                )}

                {authView === 'recovery-otp' && (
                  <div className="space-y-3 rounded-xl border border-purple-500/30 bg-[#070a18] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-purple-200">Reset Password via Email OTP</span>
                      <span className="text-[11px] text-slate-400">{normalizedEmail}</span>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Enter 6-digit recovery code"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-sm font-mono tracking-widest text-white focus:border-pink-500 focus:outline-none"
                    />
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
                      name="confirm-new-password" autoComplete="new-password" placeholder="Confirm new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-xs text-white focus:border-pink-500 focus:outline-none"
                    />
                    <div className="flex justify-end text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('form');
                          setOtpCode('');
                          setOtpRequestId(''); setPassword('');
                          setNewPassword('');
                          setConfirmPassword('');
                          setFeedback(null);
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        Back to login
                      </button>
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
                      name="confirm-new-password" autoComplete="new-password" placeholder="Confirm new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-xs text-white focus:border-pink-500 focus:outline-none"
                    />
                  </div>
                )}

                {!isPasswordRecovery &&
                  authView !== 'set-password' &&
                  authView !== 'signup-otp' &&
                  authView !== 'recovery-otp' &&
                  mode === 'login' && (
                    <div className="flex items-center justify-end text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView(authView === 'forgot' ? 'form' : 'forgot'); setPassword(''); setOtpCode(''); setNewPassword(''); setConfirmPassword('');
                          setFeedback(null);
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        {authView === 'forgot' ? 'Back to password sign in' : 'Forgot password? (Email OTP)'}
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
                    ? 'Verify OTP & Create Account'
                    : authView === 'recovery-otp'
                    ? 'Verify OTP & Reset Password'
                    : authView === 'forgot'
                    ? 'Send Recovery OTP'
                    : mode === 'signup'
                    ? 'Send Email Verification OTP'
                    : 'Sign In to KYU CONNECT'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {showTerms && (
        <TermsDialog
          onAccept={() => {
            setShowTerms(false);
            setTermsAccepted(true);
            requestSignupCode();
          }}
          onDecline={() => {
            setShowTerms(false);
            setFeedback({ type: 'error', text: 'You need to accept the terms to join KYU CONNECT.' });
          }}
        />
      )}

      {welcomeName !== null && <Welcome name={welcomeName} onClose={() => setWelcomeName(null)} />}

      {reportingMember && (
        <SafetyReportModal
          targetMember={reportingMember}
          onClose={() => setReportingMember(null)}
        />
      )}
    </main>
  );
}
