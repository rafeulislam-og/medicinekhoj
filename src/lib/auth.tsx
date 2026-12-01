import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabase, hasSupabase } from './supabase';
import { db, setDbUser } from './db';

export type Role = 'user' | 'pharmacy' | 'admin';
export interface Profile {
  id: string;
  full_name: string | null;
  phone?: string | null;
  role: Role;
  language?: 'en' | 'bn';
}

export interface SignUpOutcome {
  error: string | null;
  needsConfirmation: boolean;
}

interface AuthState {
  user: { id: string; email: string } | null;
  profile: Profile | null;
  loading: boolean;
  configured: boolean;
  recoveryMode: boolean;
  authNotice: string | null;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string, name: string, role: 'user' | 'pharmacy') => Promise<SignUpOutcome>;
  resendConfirmation: (email: string) => Promise<string | null>;
  requestPasswordReset: (email: string) => Promise<string | null>;
  updatePassword: (newPassword: string) => Promise<string | null>;
  updateProfile: (patch: { full_name?: string | null; phone?: string | null; language?: 'en' | 'bn' }) => Promise<string | null>;
  signOut: () => Promise<void>;
  clearAuthMessages: () => void;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

const VALID_OTP_TYPES = new Set<EmailOtpType>(['signup', 'email', 'recovery', 'magiclink', 'invite', 'email_change']);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthState['user']>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadProfile = async (id: string) => {
    try {
      const p = await db.get<Profile>('profiles', id);
      setProfile(p);
    } catch {
      setProfile(null);
    }
  };

  const applySessionUser = async (u: AuthState['user']) => {
    setUser(u);
    setDbUser(u?.id ?? null);
    if (u) await loadProfile(u.id);
    else setProfile(null);
    setLoading(false);
  };

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const init = async () => {
      const url = new URL(window.location.href);
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
      const errDesc = url.searchParams.get('error_description') || hashParams.get('error_description');
      const tokenHash = url.searchParams.get('token_hash');
      const otpType = url.searchParams.get('type') as EmailOtpType | null;
      const hashType = hashParams.get('type');
      const confirmedFlag = url.searchParams.get('confirmed');

      if (errDesc) {
        setAuthError(errDesc.replace(/\+/g, ' '));
        window.history.replaceState({}, '', url.pathname);
      } else if (tokenHash && otpType && VALID_OTP_TYPES.has(otpType)) {
        const { error } = await supabase!.auth.verifyOtp({ token_hash: tokenHash, type: otpType });
        window.history.replaceState({}, '', otpType === 'recovery' ? `${url.pathname}?mode=reset` : url.pathname);
        if (error) setAuthError(error.message);
        else if (otpType === 'recovery') setRecoveryMode(true);
        else setAuthNotice('Email confirmed! You are now signed in.');
      } else if (hashType === 'recovery') {
        setRecoveryMode(true);
      } else if (confirmedFlag === '1') {
        setAuthNotice('Email confirmed! You can now continue.');
        url.searchParams.delete('confirmed');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
      }

      const { data } = await supabase!.auth.getSession();
      if (!mounted) return;
      await applySessionUser(
        data.session ? { id: data.session.user.id, email: data.session.user.email ?? '' } : null,
      );
    };

    void init();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      void applySessionUser(session ? { id: session.user.id, email: session.user.email ?? '' } : null);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requireClient = () => {
    if (!supabase) throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
    return supabase;
  };

  const value: AuthState = {
    user,
    profile,
    loading,
    configured: hasSupabase,
    recoveryMode,
    authNotice,
    authError,

    clearAuthMessages() {
      setAuthNotice(null);
      setAuthError(null);
    },

    async signIn(email, password) {
      try {
        const sb = requireClient();
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) return error.message;
        if (data.session) {
          await applySessionUser({ id: data.session.user.id, email: data.session.user.email ?? email });
        }
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },

    async signUp(email, password, name, role) {
      if (password.length < 8) return { error: 'Password must be at least 8 characters.', needsConfirmation: false };
      try {
        const sb = requireClient();
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth?confirmed=1`,
            data: { full_name: name, role },
          },
        });
        if (error) return { error: error.message, needsConfirmation: false };
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          return {
            error: 'An account with this email already exists. Please sign in or reset your password.',
            needsConfirmation: false,
          };
        }
        if (data.session) {
          await applySessionUser({ id: data.session.user.id, email: data.session.user.email ?? email });
          return { error: null, needsConfirmation: false };
        }
        return { error: null, needsConfirmation: true };
      } catch (e) {
        return { error: (e as Error).message, needsConfirmation: false };
      }
    },

    async resendConfirmation(email) {
      try {
        const sb = requireClient();
        const { error } = await sb.auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: `${window.location.origin}/auth?confirmed=1` },
        });
        return error?.message ?? null;
      } catch (e) {
        return (e as Error).message;
      }
    },

    async requestPasswordReset(email) {
      try {
        const sb = requireClient();
        const { error } = await sb.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth?mode=reset`,
        });
        return error?.message ?? null;
      } catch (e) {
        return (e as Error).message;
      }
    },

    async updatePassword(newPassword) {
      if (newPassword.length < 8) return 'Password must be at least 8 characters.';
      try {
        const sb = requireClient();
        const { error } = await sb.auth.updateUser({ password: newPassword });
        if (error) return error.message;
        setRecoveryMode(false);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },

    async updateProfile(patch) {
      if (!user) return 'Not signed in.';
      try {
        await db.update('profiles', user.id, patch);
        await loadProfile(user.id);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },

    async signOut() {
      if (supabase) await supabase.auth.signOut();
      setRecoveryMode(false);
      await applySessionUser(null);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
