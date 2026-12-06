import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const AuthContext = createContext(null);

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

  async function signUpStudent({ fullName, email, password }) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };

    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      return {
        error: {
          message: 'Enter a valid email address (any email provider is accepted).',
        },
      };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            full_name: String(fullName || '').trim(),
            email: normalizedEmail,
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
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };

    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      return {
        error: {
          message: 'Enter a valid email address to receive a password reset link.',
        },
      };
    }

    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;

    const { data, error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo,
    });
    return { data, error: error ? { message: formatAuthError(error) } : null };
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
        signUpStudent,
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

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
