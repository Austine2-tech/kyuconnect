import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const AuthContext = createContext(null);

const configuredOtpApiUrl = String(import.meta.env.VITE_OTP_API_URL || '').trim();
const OTP_API_BASE = import.meta.env.DEV
  ? (configuredOtpApiUrl || 'http://localhost:4000').replace(/\/+$/, '')
  : '';

// eslint-disable-next-line react-refresh/only-export-components -- small helper used beside sign-in
export function isValidEmail(emailStr = '') {
  const cleaned = String(emailStr || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
}

function formatAuthError(err, fallback = 'Unable to complete authentication request. Please try again.') {
  if (!err) return fallback;
  if (typeof err === 'string') {
    const message = err.trim();
    return message && message !== '{}' ? message : fallback;
  }
  if (typeof err === 'object') {
    const parts = [
      err.message,
      err.error_description,
      err.msg,
      err.error,
      err.details,
      err.hint,
    ].filter((part) => typeof part === 'string' && part.trim() && part.trim() !== '{}');
    if (err.code) parts.push(`[code: ${err.code}]`);
    if (err.status) parts.push(`[status: ${err.status}]`);
    if (parts.length > 0) return parts.join(' ');
  }
  return fallback;
}

async function postOtpApi(path, payload) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45_000);

  try {
    const response = await fetch(`${OTP_API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
    }

    if (!response.ok) {
      return {
        data: null,
        error: {
          message: formatAuthError(
            data?.error,
            `OTP request failed [status: ${response.status}]`
          ),
        },
      };
    }
    return { data, error: null };
  } catch (error) {
    return {
      data: null,
      error: {
        message: controller.signal.aborted || error?.name === 'AbortError'
          ? 'The OTP request timed out. The email may still arrive; check your inbox and spam folder before requesting another code.'
          : 'Could not connect to the OTP service. Check the backend URL and allowed site origin, then try again.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(isSupabaseConfigured && Boolean(supabase));

  const fetchProfile = useCallback(async (userId) => {
    if (!supabase || !userId) {
      setProfile(null);
      return null;
    }
    const { data, error } = await supabase.rpc('get_my_profile');
    const ownProfile = Array.isArray(data) ? data[0] : data;
    if (!error && ownProfile) {
      setProfile(ownProfile);
      return ownProfile;
    }
    if (error) console.error('Unable to load private profile details:', error);
    setProfile(null);
    return null;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(async ({ data: { session: currentSession } }) => {
      if (!mounted) return;
      setSession(currentSession);
      if (currentSession?.user) {
        await fetchProfile(currentSession.user.id);
      }
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      setSession(nextSession);
      if (nextSession?.user) {
        await fetchProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  async function sendEmailOtp({ email, purpose = 'signup' }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      return {
        data: null,
        error: { message: 'Enter a valid email address (any email provider is allowed).' },
      };
    }
    return postOtpApi('/api/send-otp', {
      email: normalizedEmail,
      purpose: purpose === 'recovery' ? 'recovery' : 'signup',
    });
  }

  async function verifySignupOtpAndRegister({
    fullName,
    email,
    password,
    code,
    otpRequestId,
    termsVersion,
  }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const verifyRes = await postOtpApi('/api/verify-otp', {
      email: normalizedEmail,
      code: String(code || '').trim(),
      password,
      fullName: String(fullName || '').trim(),
      otpRequestId,
      termsVersion,
      purpose: 'signup',
    });
    if (verifyRes.error) return verifyRes;

    if (!supabase) {
      return { data: verifyRes.data, error: null };
    }

    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (signInErr) {
      return {
        data: verifyRes.data,
        error: { message: formatAuthError(signInErr) },
      };
    }

    if (signInData?.session) {
      setSession(signInData.session);
      await fetchProfile(signInData.session.user.id);
    }

    return {
      data: { ...verifyRes.data, session: signInData?.session || null },
      error: null,
    };
  }

  async function verifyRecoveryOtpAndReset({ email, code, newPassword, otpRequestId }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    return postOtpApi('/api/verify-otp', {
      email: normalizedEmail,
      code: String(code || '').trim(),
      password: newPassword,
      otpRequestId,
      purpose: 'recovery',
    });
  }

  async function signInStudent({ email, password }) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };

    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      return {
        error: {
          message: 'Enter a valid email address.',
        },
      };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    return { data, error: error ? { message: formatAuthError(error) } : null };
  }

  async function sendPasswordReset(email) {
    return sendEmailOtp({ email, purpose: 'recovery' });
  }

  async function updatePassword(newPassword) {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase is not configured.' } };
    }
    const res = await supabase.auth.updateUser({ password: newPassword });
    if (!res.error) {
      setIsPasswordRecovery(false);
    }
    return {
      ...res,
      error: res.error ? { message: formatAuthError(res.error) } : null,
    };
  }

  async function signOutStudent() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setIsPasswordRecovery(false);
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        isSupabaseConfigured,
        sendEmailOtp,
        verifySignupOtpAndRegister,
        verifyRecoveryOtpAndReset,
        signInStudent,
        sendPasswordReset,
        updatePassword,
        isPasswordRecovery,
        clearPasswordRecovery: () => setIsPasswordRecovery(false),
        signOutStudent,
        refreshProfile: () => (session?.user ? fetchProfile(session.user.id) : null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
