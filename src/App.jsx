import { useEffect, useState, useCallback, useMemo } from 'react';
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
  Users, CalendarDays, Store, LifeBuoy,
  UserCheck,
  HeartHandshake,
  Flag,
  Search,
  Newspaper,
  Flame,
} from 'lucide-react';
import CampusEventsHub from './components/CampusEventsHub';
import CampusMarketplaceHub from './components/CampusMarketplaceHub';
import SupportHub from './components/SupportHub';
import { AuthProvider, useAuth, isAtLeast18, isKyuEmail } from './context/AuthContext';
import { supabase } from './lib/supabase';
import ProfileSetup from './components/ProfileSetup';
import IntroductionsHub from './components/IntroductionsHub';
import SafetyReportModal from './components/SafetyReportModal';
import CampusFeed from './components/CampusFeed';
import UmalayaHub from './components/UmalayaHub';

function CampusDirectory({ currentUserId, onRequestIntro, onReportMember, refreshTrigger }) {
  const [members, setMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const loadMembers = useCallback(async () => {
    if (!supabase) return;
    setLoadingMembers(true);
    const { data, error } = await supabase
      .from('profiles')
      .select(
        'id, user_code, username, full_name, school_faculty, course, year_of_study, looking_for, bio, interests, is_kyu_verified'
      )
      .order('created_at', { ascending: false })
      .limit(40);

    if (!error && data) {
      setMembers(data.filter((m) => m.id !== currentUserId));
    }
    setLoadingMembers(false);
  }, [currentUserId]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers, refreshTrigger]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const interestsText = Array.isArray(m.interests) ? m.interests.join(' ') : '';
      return (
        (m.full_name || '').toLowerCase().includes(q) ||
        (m.username || '').toLowerCase().includes(q) ||
        (m.user_code || '').toLowerCase().includes(q) ||
        (m.course || '').toLowerCase().includes(q) ||
        (m.school_faculty || '').toLowerCase().includes(q) ||
        interestsText.toLowerCase().includes(q)
      );
    });
  }, [members, searchQuery]);

  if (loadingMembers) {
    return <p className="py-8 text-center text-xs text-purple-300">Loading KyU student community...</p>;
  }

  if (members.length === 0) {
    return (
      <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center space-y-2">
        <Users className="h-6 w-6 text-pink-400 mx-auto" />
        <p className="text-sm font-medium text-white">You&apos;re an early member on KYU CONNECT</p>
        <p className="text-xs text-slate-400">
          Complete your profile first—as more 18+ KyU students join, verified campus profiles will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by name, @username, User ID, course, or interest..."
          className="w-full rounded-xl bg-[#070a18] border border-slate-800 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
        />
      </div>

      {filteredMembers.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400 rounded-xl bg-[#070a18] border border-slate-800">
          No campus profiles match &ldquo;{searchQuery}&rdquo;.
        </p>
      ) : (
        <div className="space-y-3 max-h-[26rem] overflow-y-auto pr-1">
          {filteredMembers.map((member) => (
            <div
              key={member.id}
              className="rounded-xl bg-[#070a18] border border-slate-800 p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    {member.full_name}
                    {member.is_kyu_verified && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {member.username ? `@${member.username}` : 'member'} {member.user_code ? ` • ID: ${member.user_code}` : ''}
                  </p>
                  <p className="text-xs text-purple-300 mt-0.5">
                    {member.course || 'KyU Student'}
                    {member.year_of_study ? ` • Year ${member.year_of_study}` : ''}
                  </p>
                </div>
                <span className="rounded-full bg-purple-950/70 border border-purple-500/30 px-2.5 py-0.5 text-[11px] text-pink-300 shrink-0">
                  {member.looking_for || 'Campus Connect'}
                </span>
              </div>

              {member.school_faculty && (
                <p className="text-[11px] text-slate-400">
                  {member.school_faculty}
                </p>
              )}

              {member.bio && (
                <p className="text-xs text-slate-300 leading-relaxed">
                  {member.bio}
                </p>
              )}

              {Array.isArray(member.interests) && member.interests.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {member.interests.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md bg-[#0d1126] border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => onReportMember(member)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 transition cursor-pointer"
                >
                  <Flag className="h-3 w-3" /> Report
                </button>
                <button
                  type="button"
                  onClick={() => onRequestIntro(member.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-600/90 to-pink-500/90 hover:opacity-95 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                >
                  <HeartHandshake className="h-3.5 w-3.5" /> Request Intro
                </button>
              </div>
            </div>
          ))} </div> )} </div> ); }  function AuthPortal() { const { user, profile, loading, signUpStudent, signInStudent, sendPasswordReset,
    verifySignupOtp,
    verifyRecoveryOtp,
    updatePassword,
    isPasswordRecovery,
    clearPasswordRecovery, signOutStudent, refreshProfile, } = useAuth(); const [mode, setMode] = useState('signup'); const [activeTab, setActiveTab] = useState('feed'); const [directoryMembers, setDirectoryMembers] = useState([]); const [selectedIntroTarget, setSelectedIntroTarget] = useState(''); const [reportingMember, setReportingMember] = useState(null); const [dirVersion, setDirVersion] = useState(0);  const [fullName, setFullName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [dateOfBirth, setDateOfBirth] = useState(''); const [ageConfirmed, setAgeConfirmed] = useState(false); const [submitting, setSubmitting] = useState(false); const [feedback, setFeedback] = useState(null);
  const [authView, setAuthView] = useState('form');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false); const [heroImgError, setHeroImgError] = useState(false);  const emailLooksKyu = isKyuEmail(email); const dobLooks18Plus = isAtLeast18(dateOfBirth);  useEffect(() => { if (!supabase || !user) return; supabase .from('profiles') .select('id, user_code, username, full_name, course, year_of_study, school_faculty') .neq('id', user.id) .then(({ data }) => { setDirectoryMembers(data || []); }); }, [user, dirVersion]);  async function handleResetPassword() { setFeedback(null); setSubmitting(true); const result = await sendPasswordReset(email); setSubmitting(false); if (result.error) { setFeedback({ type: 'error', text: result.error.message }); } else { setFeedback({ type: 'success', text: 'Password reset link sent to your KyU email inbox.', }); } }  async function handleSubmit(e) { e.preventDefault(); setFeedback(null);  if (mode === 'signup') { if (!emailLooksKyu) { setFeedback({ type: 'error', text: 'Registration requires a Kirinyaga University email (@kyu.ac.ke or @students.kyu.ac.ke).', }); return; } if (!dobLooks18Plus || !ageConfirmed) { setFeedback({ type: 'error', text: 'You must enter a valid 18+ birth date and confirm you are 18 or older.', }); return; } }  setSubmitting(true); const result = mode === 'signup' ? await signUpStudent({ fullName, email, password, dateOfBirth }) : await signInStudent({ email, password }); setSubmitting(false);  if (result.error) { setFeedback({ type: 'error', text: result.error.message }); return; }  if (mode === 'signup') { if (result.data?.session) { setFeedback({ type: 'success', text: 'Account created and verified! Complete your student profile below.', }); } else { setFeedback({ type: 'success', text: 'Check your KyU inbox to confirm your email address, then log in.', }); } } }  return ( <main className="relative min-h-screen bg-[#060813] text-slate-100 flex items-center justify-center py-8 px-4 sm:px-6 overflow-x-hidden"> {!heroImgError && ( <img src="/kyu-connect.jpeg" alt="Kirinyaga University Kilele Tuition Block" onError={() => setHeroImgError(true)} className="fixed inset-0 h-full w-full object-cover opacity-25 scale-105 pointer-events-none" /> )} <div className="fixed inset-0 bg-gradient-to-b from-[#060813]/80 via-[#060813]/85 to-[#060813] pointer-events-none" />  <div className="relative z-10 max-w-xl w-full rounded-2xl border border-purple-500/30 bg-[#0d1126]/95 backdrop-blur-md overflow-hidden shadow-2xl shadow-purple-950/50"> <div className="relative h-28 w-full bg-gradient-to-r from-purple-900/80 via-[#15193b] to-pink-900/70 overflow-hidden"> {!heroImgError && ( <img src="/kyu-connect.jpeg" alt="Kirinyaga University" onError={() => setHeroImgError(true)} className="h-full w-full object-cover object-center opacity-75" /> )} <div className="absolute inset-0 bg-gradient-to-t from-[#0d1126] via-[#0d1126]/40 to-transparent" /> <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#060813]/85 border border-purple-400/30 px-3 py-1 text-xs text-purple-200"> <MapPin className="h-3.5 w-3.5 text-pink-400" /> Kirinyaga University • 18+ Verified </div> </div>  <div className="p-6 sm:p-7 -mt-6 relative"> <div className="flex items-center justify-between gap-3 mb-5"> <div className="flex items-center gap-3"> <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-purple-600 to-pink-500 flex items-center justify-center shadow-lg shadow-purple-600/30"> <Sparkles className="h-6 w-6 text-white" /> </div> <div> <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">KYU CONNECT</h1> <p className="text-xs uppercase tracking-widest text-pink-400"> Meet. Connect. Explore. </p> </div> </div>  {user && ( <button type="button" onClick={signOutStudent} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#070a18] px-3 py-1.5 text-xs text-slate-300 hover:border-pink-500/50 hover:text-white transition cursor-pointer" > <LogOut className="h-3.5 w-3.5" /> Sign Out </button> )} </div>  {loading ? ( <div className="py-10 text-center text-sm text-purple-300"> Checking campus session... </div> ) : user ? ( <div className="space-y-4"> <div className="rounded-xl bg-[#070a18] border border-emerald-500/30 px-4 py-3 flex items-center justify-between gap-2"> <div> <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-xs"> <ShieldCheck className="h-4 w-4" /> <span> {profile?.role === 'admin' ? 'KyU CONNECT Admin' : profile?.is_kyu_verified ? 'Verified KyU Student' : 'Verified Member'} </span> </div> <p className="text-sm text-white font-medium mt-0.5"> {profile?.full_name || user.user_metadata?.full_name || 'KyU Student'} </p> </div> <span className="text-[11px] font-mono text-purple-300"> {profile?.user_code ? `ID: ${profile.user_code}` : 'Private Email'}
                </span>
              </div>

              {/* 5-Tab Campus Navigation */}
              <div className="grid grid-cols-5 gap-1 rounded-xl bg-[#070a18] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('feed')}
                  className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === 'feed'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Newspaper className="h-3.5 w-3.5 shrink-0" /> Feed
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('umalaya')}
                  className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === 'umalaya'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5 shrink-0" /> Umalaya
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('directory')}
                  className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === 'directory'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Users className="h-3.5 w-3.5 shrink-0" /> Directory
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('support')}
                  className={activeTab === 'support' ? 'bg-fuchsia-600 text-white' : 'text-slate-300 hover:bg-slate-800/70'}
                >
                  <LifeBuoy className="h-3.5 w-3.5 shrink-0" /> Support
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('market')}
                  className={activeTab === 'market' ? 'bg-fuchsia-600 text-white' : 'text-slate-300 hover:bg-slate-800/70'}
                >
                  <Store className="h-3.5 w-3.5 shrink-0" /> Market
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('events')}
                  className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === 'events'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" /> Events
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('intros')}
                  className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === 'intros'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <HeartHandshake className="h-3.5 w-3.5 shrink-0" /> Intros
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    activeTab === 'profile'
                      ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5 shrink-0" /> Profile
                </button>
              </div>

              {activeTab === 'feed' && (
                <CampusFeed onReportUser={(member) => setReportingMember(member)} />
              )}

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
                <CampusDirectory
                  currentUserId={user.id}
                  refreshTrigger={dirVersion}
                  onRequestIntro={(memberId) => {
                    setSelectedIntroTarget(memberId);
                    setActiveTab('intros');
                  }}
                  onReportMember={(member) => setReportingMember(member)}
                />
              )}

              {activeTab === 'market' && <CampusMarketplaceHub />}
              {activeTab === 'support' && <SupportHub />}
              {activeTab === 'events' && <CampusEventsHub />}
              {activeTab === 'intros' && (
                <IntroductionsHub
                  members={directoryMembers}
                  preselectedTargetId={selectedIntroTarget}
                />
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
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#070a18] p-1 border border-slate-800 mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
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
                  {mode === 'login' && (
                    <div className="mt-1.5 text-right">
                      <button
                        type="button"
                        onClick={handleResetPassword}
                        className="text-[11px] text-purple-300 hover:text-pink-300 transition cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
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
                      {authView === 'signup-otp'
                        ? 'Verification Link or 6-Digit Email OTP'
                        : 'Reset Link or Recovery Code'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      placeholder={authView === 'signup-otp' ? 'Enter 6-digit OTP code' : 'Enter recovery code'}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0c1126] px-3 py-2 text-xs font-mono tracking-widest text-white focus:border-pink-500 focus:outline-none"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Or click the link sent to your email.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('form');
                          setOtpCode('');
                          setFeedback(null);
                        }}
                        className="text-pink-400 hover:underline cursor-pointer"
                      >
                        Back to sign in
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'login' && !isPasswordRecovery && authView !== 'set-password' && (
                  <div className="flex items-center justify-between text-xs">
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
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView('signup-otp');
                        setFeedback(null);
                      }}
                      className="text-purple-300 hover:underline cursor-pointer"
                    >
                      Have a signup OTP?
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
                    : mode === 'signup'
                    ? 'Create Verified Student Account'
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

export default function App() {
  return (
    <AuthProvider>
      <AuthPortal />
    </AuthProvider>
  );
}
