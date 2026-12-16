import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import {
  api,
  ApiError,
  getLastRefreshFailure,
  getRefreshToken,
  IS_WEB,
  setAccessToken,
  setRefreshToken,
  setTokenRefreshHandler,
  setUnauthorizedHandler,
} from '../api/client';
import type { LoginResponse, UserProfile } from '../api/types';
import { asyncPersister } from '../api/persister';
import { queryClient } from '../api/queryClient';
import { setUnread } from '../unread';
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

/** Drop every cached response and badge count belonging to the old session. */
async function clearCachedResponses(): Promise<void> {
  queryClient.clear();
  setUnread(0);
  try {
    await asyncPersister.removeClient();
  } catch {
    // A failed disk cleanup must never block sign-out or sign-in.
  }
}

async function clearSession(): Promise<void> {
  setAccessToken(null);
  setRefreshToken(null);
  // Never let one account's cached responses (or badge count) survive into the
  // next session. `clear()` drops memory; `removeClient()` drops the disk copy.
  await Promise.all([
    clearCachedResponses(),
    storage.remove(TOKEN_KEY),
    storage.remove(REFRESH_KEY),
    storage.remove(BIOMETRIC_KEY),
    storage.remove(BIOMETRIC_AT_KEY),
    storage.remove('manatec.push_token'),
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
  /** True when an enabled biometric preference is outside its 24 h window. */
  biometricLocked: boolean;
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
  const [biometricNow, setBiometricNow] = useState(() => Date.now());
  const bootstrapRun = useRef(0);

  // Re-evaluate the 24 h window when the app returns to the foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setBiometricNow(Date.now());
    });
    return () => subscription.remove();
  }, []);

  const bootstrap = useCallback(async (showSplash = true) => {
    const runId = ++bootstrapRun.current;
    const stale = () => runId !== bootstrapRun.current;
    if (showSplash) setInitializing(true);
    setAuthError(null);
    const [available, savedBiometric, savedAt] = await Promise.all([
      isBiometricAvailable(),
      storage.get(BIOMETRIC_KEY),
      storage.get(BIOMETRIC_AT_KEY),
    ]);
    if (stale()) return;
    setBiometricAvailable(available);
    setBiometricEnabled(savedBiometric === '1');
    setBiometricAuthenticatedAt(savedAt ? Number(savedAt) : null);

    type BootstrapResult =
      | { kind: 'none' }
      | { kind: 'online' | 'offline'; profile: UserProfile }
      | { kind: 'timeout' };

    let timedOut = false;

    try {
      // Resolve to a result instead of setting state inside the promise: a
      // timed-out bootstrap must not update state after the shell has moved on.
      const initPromise = (async (): Promise<BootstrapResult> => {
        const [access, refresh] = await Promise.all([
          storage.get(TOKEN_KEY),
          storage.get(REFRESH_KEY),
        ]);
        if (stale() || timedOut) return { kind: 'none' };
        setAccessToken(access);
        // On web the refresh token lives in the HttpOnly cookie, not storage.
        setRefreshToken(IS_WEB ? null : refresh);
        if (IS_WEB) void storage.remove(REFRESH_KEY);
        if (!access && !refresh && !IS_WEB) return { kind: 'none' };
        const tokenOk = await api.ensureAccessToken();
        if (stale() || timedOut) return { kind: 'none' };
        if (!tokenOk) {
          const cached = await readCachedProfile();
          if (stale() || timedOut) return { kind: 'none' };
          if (cached && getLastRefreshFailure() === 'network') {
            return { kind: 'offline', profile: cached };
          }
          await clearSession();
          return { kind: 'none' };
        }
        const me = await api.me();
        if (stale() || timedOut) return { kind: 'none' };
        await cacheProfile(me);
        return { kind: 'online', profile: me };
      })();

      const result = await Promise.race([
        initPromise,
        new Promise<BootstrapResult>((resolve) =>
          setTimeout(() => resolve({ kind: 'timeout' }), BOOTSTRAP_TIMEOUT_MS),
        ),
      ]);

      // Nothing the slower initPromise does may touch the session after this.
      timedOut = result.kind === 'timeout';
      if (stale()) return;

      if (result.kind === 'timeout') {
        const cached = await readCachedProfile();
        if (stale()) return;
        if (cached) {
          setUser(cached);
          setOffline(true);
        } else {
          setAuthError('Unable to reach the server. Please check your connection.');
        }
        return;
      }
      if (result.kind === 'none') {
        await clearCachedResponses();
        if (stale()) return;
        setUser(null);
        setOffline(false);
        setBiometricEnabled(false);
        setBiometricAuthenticatedAt(null);
        return;
      }
      setUser(result.profile);
      setOffline(result.kind === 'offline');
    } catch (e) {
      if (stale()) return;
      // Any unreachable-API path prefers the cached session over a dead login.
      if (e instanceof ApiError && e.status === 0) {
        const cached = await readCachedProfile();
        if (stale()) return;
        if (cached) {
          setUser(cached);
          setOffline(true);
        } else {
          setAuthError(e.message);
        }
      } else {
        await clearSession();
        if (stale()) return;
        setUser(null);
        setOffline(false);
        setBiometricEnabled(false);
        setBiometricAuthenticatedAt(null);
      }
    } finally {
      if (!stale()) setInitializing(false);
    }
  }, []);

  // Retrying from inside the app must not replace the whole shell with a splash.
  const reconnect = useCallback(() => bootstrap(false), [bootstrap]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const signIn = useCallback(async (username: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res: LoginResponse = await api.login(username.trim(), password);
      setAccessToken(res.access_token);
      // Web: refresh token stays in the HttpOnly cookie; memory copy only.
      setRefreshToken(IS_WEB ? null : res.refresh_token);
      // A fresh login always starts from an empty cache, even if a previous
      // cleanup was interrupted by a crash.
      await clearCachedResponses();
      await Promise.all([
        storage.set(TOKEN_KEY, res.access_token),
        IS_WEB
          ? storage.remove(REFRESH_KEY)
          : storage.set(REFRESH_KEY, res.refresh_token),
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
    // Revoke push token + server session while access token is still set,
    // then clear local state immediately (never block on offline timeout).
    const refresh = getRefreshToken();
    const pushToken = await storage.get('manatec.push_token').catch(() => null);
    const revoke = Promise.allSettled([
      pushToken ? api.unregisterPushToken(pushToken).catch(() => undefined) : Promise.resolve(),
      api.logout(refresh),
    ]);
    setUser(null);
    setAuthError(null);
    setOffline(false);
    setBiometricEnabled(false);
    setBiometricAuthenticatedAt(null);
    await clearSession();
    await revoke;
  }, []);

  const signOutAll = useCallback(async () => {
    const pushToken = await storage.get('manatec.push_token').catch(() => null);
    const revokeAll = Promise.allSettled([
      pushToken ? api.unregisterPushToken(pushToken).catch(() => undefined) : Promise.resolve(),
      api.logoutAll().catch(() => undefined),
    ]);
    setUser(null);
    setAuthError(null);
    setOffline(false);
    setBiometricEnabled(false);
    setBiometricAuthenticatedAt(null);
    await clearSession();
    await revokeAll;
  }, []);

  const invalidate = useCallback(async () => {
    const pushToken = await storage.get('manatec.push_token').catch(() => null);
    if (pushToken) await api.unregisterPushToken(pushToken).catch(() => undefined);
    await clearSession();
    setUser(null);
    setOffline(false);
    setBiometricEnabled(false);
    setBiometricAuthenticatedAt(null);
  }, []);

  const authenticateWithBiometrics = useCallback(async (): Promise<boolean> => {
    if (!biometricAvailable) return false;
    const ok = await authenticateBiometrics();
    if (ok) {
      const now = Date.now();
      await storage.set(BIOMETRIC_AT_KEY, String(now));
      await storage.set(BIOMETRIC_KEY, '1');
      setBiometricAuthenticatedAt(now);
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

  // A token renewed mid-session must outlive the app restart. On web the
  // rotated refresh token already lives in the HttpOnly cookie.
  useEffect(() => {
    setTokenRefreshHandler((access, refresh) => {
      if (IS_WEB) {
        void storage.set(TOKEN_KEY, access);
      } else {
        void Promise.all([storage.set(TOKEN_KEY, access), storage.set(REFRESH_KEY, refresh)]);
      }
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
      reconnect,
      invalidate,
      can: (module, action) => canPerm(user, module, action),
      hasModule: (module) => hasModulePerm(user, module),
      canAny: (module) => anyAction(user, module),
      biometricAvailable,
      biometricEnabled,
      canUseBiometrics:
        biometricAvailable &&
        biometricEnabled &&
        withinBiometricWindow(biometricAuthenticatedAt, biometricNow),
      biometricLocked:
        biometricEnabled &&
        !withinBiometricWindow(biometricAuthenticatedAt, biometricNow),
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
      reconnect,
      invalidate,
      biometricAvailable,
      biometricEnabled,
      biometricAuthenticatedAt,
      biometricNow,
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