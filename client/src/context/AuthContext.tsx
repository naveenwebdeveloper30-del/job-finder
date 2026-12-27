import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { apiRequest } from '../lib/api';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  supabaseMode: boolean;
  refreshProfile: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, fullName: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  sendEmailOtp: (email: string) => Promise<void>;
  verifyEmailOtp: (email: string, token: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  signInLocalDev: (email: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = async () => {
    try {
      const data = await apiRequest<{ user: { id: string; email: string; role: 'user' | 'admin' }; profile: UserProfile }>('/api/auth/me');
      setUser({
        id: data.user.id,
        email: data.user.email,
        full_name: data.profile?.full_name || data.user.email.split('@')[0],
        role: data.user.role,
        privacy_consent: Boolean(data.profile?.privacy_consent),
        application_mode: data.profile?.application_mode || 'semi_auto',
        max_apps_per_day: data.profile?.max_apps_per_day || 10,
      });
    } catch {
      setUser(null);
    }
  };

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        if (supabase) {
          const { data } = await supabase.auth.getSession();
          if (data.session && mounted) await refreshProfile();
        } else {
          const localEmail = localStorage.getItem('jobpilot_local_email');
          if (localEmail && mounted) await refreshProfile();
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void init();

    const sub = supabase?.auth.onAuthStateChange((_event, session) => {
      if (session) void refreshProfile();
      else setUser(null);
    });
    return () => {
      mounted = false;
      sub?.data.subscription.unsubscribe();
    };
  }, []);

  const signInWithEmail = async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase Auth is not configured yet. Use Local Dev Mode or configure VITE_SUPABASE_URL.');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await refreshProfile();
  };

  const signUpWithEmail = async (email: string, password: string, fullName: string) => {
    if (!supabase) throw new Error('Supabase Auth is not configured yet. Use Local Dev Mode or configure VITE_SUPABASE_URL.');
    const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
    if (error) throw error;
  };

  const signInWithGoogle = async () => {
    if (!supabase) throw new Error('Supabase Auth is not configured yet. Configure Google OAuth in Supabase Dashboard.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/#/dashboard` },
    });
    if (error) throw error;
  };

  const sendEmailOtp = async (email: string) => {
    if (!supabase) throw new Error('Email OTP requires Supabase Auth configuration.');
    const { error } = await supabase.auth.signInWithOtp({ email });
    if (error) throw error;
  };

  const verifyEmailOtp = async (email: string, token: string) => {
    if (!supabase) throw new Error('Email OTP requires Supabase Auth configuration.');
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
    if (error) throw error;
    await refreshProfile();
  };

  const resetPassword = async (email: string) => {
    if (!supabase) throw new Error('Password reset requires Supabase Auth configuration.');
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/#/auth`,
    });
    if (error) throw error;
  };

  const signInLocalDev = async (email: string) => {
    localStorage.setItem('jobpilot_local_email', email.trim().toLowerCase());
    await refreshProfile();
  };

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut();
    localStorage.removeItem('jobpilot_local_email');
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        supabaseMode: isSupabaseConfigured,
        refreshProfile,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        sendEmailOtp,
        verifyEmailOtp,
        resetPassword,
        signOut,
        signInLocalDev,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
