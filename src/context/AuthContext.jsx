import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const AuthContext = createContext(null);

export function normalizeKenyanPhone(phoneStr = '') {
  const cleaned = String(phoneStr || '').replace(/[\s\-()]/g, '').trim();
  if (!cleaned) return '';
  if (/^\+254[17]\d{8}$/.test(cleaned)) return cleaned;
  if (/^254[17]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^0[17]\d{8}$/.test(cleaned)) return `+254${cleaned.slice(1)}`;
  if (/^[17]\d{8}$/.test(cleaned)) return `+254${cleaned}`;
  return '';
}

export function isValidKenyanPhone(phoneStr = '') {
  return Boolean(normalizeKenyanPhone(phoneStr));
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

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async (userId) => {
    if (!supabase || !userId) {
      setProfile(null);
      return null;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (!error && data) {
      setProfile(data);
      return data;
    }
    setProfile(null);
    return null;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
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
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!mounted) return;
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

  async function signUpStudent({ fullName, phone, password }) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };

    const normalizedPhone = normalizeKenyanPhone(phone);
    if (!normalizedPhone) {
      return {
        error: {
          message: 'Enter a valid Kenyan phone number (e.g., 0712345678 or +254712345678).',
        },
      };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        phone: normalizedPhone,
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            phone: normalizedPhone,
          },
        },
      });

      return {
        data,
        error: error ? { message: formatAuthError(error) } : null,
      };
    } catch (error) {
      return { data: null, error: { message: formatAuthError(error) } };
    }
  }

  async function signInStudent({ phone, password }) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };
    const normalizedPhone = normalizeKenyanPhone(phone);
    if (!normalizedPhone) {
      return {
        error: {
          message: 'Enter a valid Kenyan phone number (e.g., 0712345678 or +254712345678).',
        },
      };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      phone: normalizedPhone,
      password,
    });
    return { data, error: error ? { message: formatAuthError(error) } : null };
  }

  async function sendPasswordReset(phone) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };
    const normalizedPhone = normalizeKenyanPhone(phone);
    if (!normalizedPhone) {
      return {
        error: {
          message: 'Enter a valid Kenyan phone number (e.g., 0712345678 or +254712345678).',
        },
      };
    }

    const { data, error } = await supabase.auth.signInWithOtp({
      phone: normalizedPhone,
      options: { shouldCreateUser: false },
    });
    return { data, error: error ? { message: formatAuthError(error) } : null };
  }

  async function verifySignupOtp(phone, token) {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase is not configured.' } };
    }
    const normalizedPhone = normalizeKenyanPhone(phone);
    const cleanToken = String(token || '').trim();
    const res = await supabase.auth.verifyOtp({
      phone: normalizedPhone,
      token: cleanToken,
      type: 'sms',
    });
    if (!res.error && res.data?.session) {
      setSession(res.data.session);
      await fetchProfile(res.data.session.user.id);
    }
    return {
      ...res,
      error: res.error ? { message: formatAuthError(res.error) } : null,
    };
  }

  async function verifyRecoveryOtp(phone, token) {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase is not configured.' } };
    }
    const normalizedPhone = normalizeKenyanPhone(phone);
    const cleanToken = String(token || '').trim();
    const res = await supabase.auth.verifyOtp({
      phone: normalizedPhone,
      token: cleanToken,
      type: 'sms',
    });
    if (!res.error) {
      setIsPasswordRecovery(true);
      if (res.data?.session) {
        setSession(res.data.session);
      }
    }
    return {
      ...res,
      error: res.error ? { message: formatAuthError(res.error) } : null,
    };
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
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        isSupabaseConfigured,
        signUpStudent,
        signInStudent,
        sendPasswordReset,
        verifySignupOtp,
        verifyRecoveryOtp,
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

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}