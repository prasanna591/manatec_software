import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import {
  api,
  ApiError,
  getLastRefreshFailure,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
  setTokenRefreshHandler,
  setUnauthorizedHandler,
} from '../api/client';
import type { LoginResponse, UserProfile } from '../api/types';
import { storage } from './storage';
import {
  cacheProfile,
  clearCachedProfile,
  readCachedProfile,
} from './profileCache';
import {
  anyAction,
  can as canPerm,
  hasModule as hasModulePerm,
  type Action,
} from './permissions';
import {
  authenticateBiometrics,
  BIOMETRIC_AT_KEY,
  BIOMETRIC_KEY,
  isBiometricAvailable,
  withinBiometricWindow,
} from './biometrics';

const TOKEN_KEY = 'manatec.access_token';
const REFRESH_KEY = 'manatec.refresh_token';

async function clearSession(): Promise<void> {
  setAccessToken(null);
  setRefreshToken(null);
  await Promise.all([
    storage.remove(TOKEN_KEY),
    storage.remove(REFRESH_KEY),
    storage.remove(BIOMETRIC_KEY),
    storage.remove(BIOMETRIC_AT_KEY),
    clearCachedProfile(),
  ]);
}

interface AuthContextValue {
  user: UserProfile | null;
  initializing: boolean;
  signingIn: boolean;
  authError: string | null;
  /**
   * True when the session was restored from cache because the API was
   * unreachable. Screens may show an "offline" hint; mutations still require
   * the server.
   */
  offline: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Revoke every session on all devices, then clear locally (AGENT.md §3). */
  signOutAll: () => Promise<void>;
  reconnect: () => Promise<void>;
  can: (module: string, action: Action) => boolean;
  hasModule: (module: string) => boolean;
  canAny: (module: string) => boolean;
  /** Call when the API answers 401 so the shell falls back to the login screen. */
  invalidate: () => Promise<void>;
  /** True when the device has biometric hardware and enrolled credentials. */
  biometricAvailable: boolean;
  /** True when the user has opted into biometric re-auth. */
  biometricEnabled: boolean;
  /** True when biometrics can be used to restore the session right now. */
  canUseBiometrics: boolean;
  /** Authenticate with the device biometric (Face ID / fingerprint). */
  authenticateWithBiometrics: () => Promise<boolean>;
  /** Opt the current session into biometric re-auth for 24 h. */
  enableBiometrics: () => Promise<void>;
  /** Opt out of biometric re-auth. */
  disableBiometrics: () => Promise<void>;
}

const BOOTSTRAP_TIMEOUT_MS = 10000;

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricAuthenticatedAt, setBiometricAuthenticatedAt] = useState<number | null>(null);

  const bootstrap = useCallback(async () => {
    setInitializing(true);
    setAuthError(null);
    const [available, savedBiometric, savedAt] = await Promise.all([
      isBiometricAvailable(),
      storage.get(BIOMETRIC_KEY),
      storage.get(BIOMETRIC_AT_KEY),
    ]);
    setBiometricAvailable(available);
    setBiometricEnabled(savedBiometric === '1');
    setBiometricAuthenticatedAt(savedAt ? Number(savedAt) : null);

    type BootstrapResult =
      | { kind: 'none' }
      | { kind: 'online' | 'offline'; profile: UserProfile }
      | { kind: 'timeout' };

    try {
      // Resolve to a result instead of setting state inside the promise: a
      // timed-out bootstrap must not update state after the shell has moved on.
      const initPromise = (async (): Promise<BootstrapResult> => {
        const [access, refresh] = await Promise.all([
          storage.get(TOKEN_KEY),
          storage.get(REFRESH_KEY),
        ]);
        setAccessToken(access);
        setRefreshToken(refresh);
        if (!access && !refresh) return { kind: 'none' };
        if (!(await api.ensureAccessToken())) {
          const cached = await readCachedProfile();
          if (cached && getLastRefreshFailure() === 'network') {
            return { kind: 'offline', profile: cached };
          }
          await clearSession();
          return { kind: 'none' };
        }
        const me = await api.me();
        await cacheProfile(me);
        return { kind: 'online', profile: me };
      })();

      const result = await Promise.race([
        initPromise,
        new Promise<BootstrapResult>((resolve) =>
          setTimeout(() => resolve({ kind: 'timeout' }), BOOTSTRAP_TIMEOUT_MS),
        ),
      ]);

      if (result.kind === 'timeout') {
        const cached = await readCachedProfile();
        if (cached) {
          setUser(cached);
          setOffline(true);
        } else {
          setAuthError('Unable to reach the server. Please check your connection.');
        }
        return;
      }
      if (result.kind === 'none') {
        setUser(null);
        setOffline(false);
        setBiometricEnabled(false);
        setBiometricAuthenticatedAt(null);
        return;
      }
      setUser(result.profile);
      setOffline(result.kind === 'offline');
    } catch (e) {
      // Any unreachable-API path prefers the cached session over a dead login.
      if (e instanceof ApiError && e.status === 0) {
        const cached = await readCachedProfile();
        if (cached) {
          setUser(cached);
          setOffline(true);
        } else {
          setAuthError(e.message);
        }
      } else {
        await clearSession();
        setUser(null);
        setOffline(false);
        setBiometricEnabled(false);
        setBiometricAuthenticatedAt(null);
      }
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const signIn = useCallback(async (username: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res: LoginResponse = await api.login(username.trim(), password);
      setAccessToken(res.access_token);
      setRefreshToken(res.refresh_token);
      await Promise.all([
        storage.set(TOKEN_KEY, res.access_token),
        storage.set(REFRESH_KEY, res.refresh_token),
      ]);
      await cacheProfile(res.user);
      setUser(res.user);
      setOffline(false);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Sign in failed');
      throw e;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await api.logout(getRefreshToken());
    await clearSession();
    await Promise.all([storage.remove(BIOMETRIC_KEY), storage.remove(BIOMETRIC_AT_KEY)]);
    setUser(null);
    setAuthError(null);
    setOffline(false);
    setBiometricEnabled(false);
  }, []);

  const signOutAll = useCallback(async () => {
    try {
      await api.logoutAll();
    } catch {
      // token may already be dead; local clear below is the important part
    }
    await clearSession();
    await Promise.all([storage.remove(BIOMETRIC_KEY), storage.remove(BIOMETRIC_AT_KEY)]);
    setUser(null);
    setAuthError(null);
    setOffline(false);
    setBiometricEnabled(false);
  }, []);

  const invalidate = useCallback(async () => {
    await clearSession();
    await Promise.all([storage.remove(BIOMETRIC_KEY), storage.remove(BIOMETRIC_AT_KEY)]);
    setUser(null);
    setOffline(false);
    setBiometricEnabled(false);
  }, []);

  const authenticateWithBiometrics = useCallback(async (): Promise<boolean> => {
    if (!biometricAvailable) return false;
    const ok = await authenticateBiometrics();
    if (ok) {
      await storage.set(BIOMETRIC_AT_KEY, String(Date.now()));
      await storage.set(BIOMETRIC_KEY, '1');
      setBiometricEnabled(true);
    }
    return ok;
  }, [biometricAvailable]);

  const enableBiometrics = useCallback(async (): Promise<void> => {
    const ok = await authenticateWithBiometrics();
    if (!ok) throw new Error('Biometric authentication failed');
  }, [authenticateWithBiometrics]);

  const disableBiometrics = useCallback(async (): Promise<void> => {
    await Promise.all([
      storage.remove(BIOMETRIC_KEY),
      storage.remove(BIOMETRIC_AT_KEY),
    ]);
    setBiometricEnabled(false);
  }, []);

  // Any 401 from the API drops straight to the login screen, so screens never
  // have to special-case an expired token.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void invalidate();
    });
    return () => setUnauthorizedHandler(null);
  }, [invalidate]);

  // A token renewed mid-session must outlive the app restart.
  useEffect(() => {
    setTokenRefreshHandler((access, refresh) => {
      void Promise.all([storage.set(TOKEN_KEY, access), storage.set(REFRESH_KEY, refresh)]);
    });
    return () => setTokenRefreshHandler(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      initializing,
      signingIn,
      authError,
      offline,
      signIn,
      signOut,
      signOutAll,
      reconnect: bootstrap,
      invalidate,
      can: (module, action) => canPerm(user, module, action),
      hasModule: (module) => hasModulePerm(user, module),
      canAny: (module) => anyAction(user, module),
      biometricAvailable,
      biometricEnabled,
      canUseBiometrics:
        biometricAvailable &&
        biometricEnabled &&
        withinBiometricWindow(biometricAuthenticatedAt),
      authenticateWithBiometrics,
      enableBiometrics,
      disableBiometrics,
    }),
    [
      user,
      initializing,
      signingIn,
      authError,
      offline,
      signIn,
      signOut,
      signOutAll,
      bootstrap,
      invalidate,
      biometricAvailable,
      biometricEnabled,
      biometricAuthenticatedAt,
      authenticateWithBiometrics,
      enableBiometrics,
      disableBiometrics,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}