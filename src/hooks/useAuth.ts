import { createContext, useContext, useState, useEffect, useRef, useMemo, createElement, type ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { User, Session } from '@supabase/supabase-js';

const AUTH_READY_TIMEOUT_MS = 4000;

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isAdmin: boolean;
  isSupport: boolean;
  isReseller: boolean;
  isBanned: boolean;
  signOut: () => Promise<void>;
  refreshProfile: (userId: string | null) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSupport, setIsSupport] = useState(false);
  const profileRequest = useRef(0);
  const [isReseller, setIsReseller] = useState(false);
  const [isBanned, setIsBanned] = useState(false);

  const clearProfile = () => {
    profileRequest.current++;
    setIsAdmin(false);
    setIsSupport(false);
    setIsReseller(false);
    setIsBanned(false);
  };

  const refreshProfile = async (userId: string | null) => {
    if (!userId) {
      clearProfile();
      return;
    }
    const request = ++profileRequest.current;

    try {
      console.debug('[Auth] Fetching profile for userId:', userId.slice(0, 8) + '...');

      const [profileRes, rolesRes] = await Promise.all([
        supabase.from('profiles').select('is_active').eq('user_id', userId).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', userId),
      ]);
      if (request !== profileRequest.current) return;
      const error = profileRes.error || rolesRes.error;
      const data = profileRes.data;
      const roles = (rolesRes.data || []).map((r: any) => r.role);

      if (error) {
        console.error('[Auth] Profile fetch error:', error);
        clearProfile();
        return;
      }

      if (!data) {
        console.warn('[Auth] No profile data found for userId:', userId.slice(0, 8) + '...');
        clearProfile();
        return;
      }

      const userRole = roles.includes('admin') ? 'admin' : (roles[0] ?? null);
      const isActive = data?.is_active ?? true;
      const isUserReseller = roles.includes('reseller');

      console.debug('[Auth] Profile loaded:', {
        role: userRole,
        is_active: isActive,
        isAdmin: userRole === 'admin',
        isReseller: isUserReseller,
      });

      setIsAdmin(userRole === 'admin');
      setIsSupport(roles.includes('support'));
      setIsReseller(isUserReseller);
      setIsBanned(isActive === false);

      if (userRole === 'admin') {
        console.log('[Auth] ✓ Admin user verified:', userId.slice(0, 8) + '...');
      }
    } catch (err) {
      console.error('[Auth] refreshProfile catch error:', err);
      if (request === profileRequest.current) clearProfile();
    }
  };

  useEffect(() => {
    console.debug('[Auth] Initializing auth state (shared context)...');
    let isActive = true;
    let currentUserId: string | null = null;

    const applySession = (nextSession: Session | null, isInitial = false) => {
      if (!isActive) return;

      const changedUser = currentUserId !== (nextSession?.user?.id ?? null);
      currentUserId = nextSession?.user?.id ?? null;
      if (changedUser) clearProfile();
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (nextSession?.user) {
        if (isInitial || changedUser) setLoading(true);

        const profileUserId = nextSession.user.id;
        const profileTimeout = window.setTimeout(() => {
          if (isActive && currentUserId === profileUserId) setLoading(false);
        }, AUTH_READY_TIMEOUT_MS);

        void refreshProfile(nextSession.user.id).finally(() => {
          window.clearTimeout(profileTimeout);
          if (isActive && currentUserId === profileUserId) setLoading(false);
        });
      } else {
        clearProfile();
        setLoading(false);
      }
    };

    const readyTimeout = window.setTimeout(() => {
      if (!isActive) return;
      console.warn('[Auth] Session/profile timeout — rendering app in resilient mode');
      setLoading(false);
    }, AUTH_READY_TIMEOUT_MS);

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        console.debug('[Auth] Auth state changed:', { event: _event, hasSession: !!nextSession });

        const nextUserId = nextSession?.user?.id ?? null;
        // Supabase dispara este callback (SIGNED_IN/TOKEN_REFRESHED) cada vez
        // que la pestaña vuelve a estar visible, incluso sin cambio real de
        // usuario. Si es el mismo usuario, solo refrescamos el token de
        // sesión sin recrear `user` ni volver a pedir el perfil — evita que
        // toda la app (dashboards, panel admin) se re-renderice y muestre
        // spinners de carga al volver de otra pestaña.
        if (isActive && _event !== 'SIGNED_OUT' && nextUserId && nextUserId === currentUserId) {
          setSession(nextSession);
          return;
        }

        applySession(nextSession, false);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      console.debug('[Auth] Initial session check:', { hasSession: !!session });
      applySession(session, true);
    }).catch((err) => {
      if (!isActive) return;
      console.error('[Auth] getSession error:', err);
      setLoading(false);
    }).finally(() => {
      window.clearTimeout(readyTimeout);
    });

    return () => {
      isActive = false;
      window.clearTimeout(readyTimeout);
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    try {
      console.debug('[Auth] Signing out user...');
      await supabase.auth.signOut();
      setUser(null);
      setSession(null);
      clearProfile();
    } catch (err) {
      console.error('[Auth] Sign out error:', err);
    }
  };

  const value = useMemo<AuthContextValue>(
    () => ({ user, session, loading, isAdmin, isSupport, isReseller, isBanned, signOut, refreshProfile }),
    [user, session, loading, isAdmin, isSupport, isReseller, isBanned],
  );

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  }
  return ctx;
}
