import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const AuthContext = createContext(null);

export function isAtLeast18(dateOfBirthStr) {
  if (!dateOfBirthStr) return false;
  const dob = new Date(`${dateOfBirthStr}T00:00:00`);
  if (Number.isNaN(dob.getTime())) return false;

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 18;
}

export function isKyuEmail(emailStr = '') {
  const normalized = emailStr.trim().toLowerCase();
  return normalized.endsWith('@kyu.ac.ke') || normalized.endsWith('@students.kyu.ac.ke');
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

  async function signUpStudent({ fullName, email, password, dateOfBirth }) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };

    const cleanEmail = email.trim().toLowerCase();
    if (!isKyuEmail(cleanEmail)) {
      return {
        error: {
          message: 'Please use a valid Kirinyaga University email (@kyu.ac.ke or @students.kyu.ac.ke).',
        },
      };
    }

    if (!isAtLeast18(dateOfBirth)) {
      return {
        error: {
          message: 'KYU CONNECT is strictly for students aged 18 and above.',
        },
      };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            date_of_birth: dateOfBirth,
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
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    return { data, error };
  }

  async function sendPasswordReset(email) {
    if (!supabase) return { error: { message: 'Supabase client is not configured.' } };
    const cleanEmail = email.trim().toLowerCase();
    if (!isKyuEmail(cleanEmail)) {
      return {
        error: {
          message: 'Enter a valid Kirinyaga University email (@kyu.ac.ke or @students.kyu.ac.ke).',
        },
      };
    }
    return supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/`,
    });
  }

    async function verifySignupOtp(email, token) {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase is not configured.' } };
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanToken = String(token || '').trim();
    const res = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'signup',
    });
    if (!res.error && res.data?.session) {
      setSession(res.data.session);
      await fetchProfile(res.data.session.user.id);
    }
    return res;
  }

  async function verifyRecoveryOtp(email, token) {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase is not configured.' } };
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanToken = String(token || '').trim();
    const res = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'recovery',
    });
    if (!res.error) {
      setIsPasswordRecovery(true);
      if (res.data?.session) {
        setSession(res.data.session);
      }
    }
    return res;
  }

  async function updatePassword(newPassword) {
    if (!supabase) {
      return { data: null, error: { message: 'Supabase is not configured.' } };
    }
    const res = await supabase.auth.updateUser({ password: newPassword });
    if (!res.error) {
      setIsPasswordRecovery(false);
    }
    return res;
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