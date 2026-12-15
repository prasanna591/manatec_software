import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Resolve the backend host.
 *
 * On a device/emulator `127.0.0.1` points at the device itself, so we reuse the
 * Metro host from `hostUri` and swap in the API port. On web dev use localhost.
 * Production web is served by `web-mobile/serve.mjs`, which proxies `/api`.
 * Override with EXPO_PUBLIC_API_URL when needed.
 */
export function hostFromUri(uri: string | undefined | null): string | null {
  if (!uri) return null;
  const stripped = uri.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  const hostPort = stripped.split('/')[0];
  const host = hostPort.startsWith('[')
    ? hostPort.slice(1).split(']')[0]
    : hostPort.split(':')[0];
  if (!host || host === '127.0.0.1' || host === 'localhost' || host === '::1') return null;
  return host;
}

export function resolveApiBase(): string {
  const override = process.env.EXPO_PUBLIC_API_URL;
  if (override) {
    const base = override.replace(/\/$/, '');
    // Production builds must use HTTPS - except local/web same-origin bases.
    const sameOriginWeb = Platform.OS === 'web' && base.startsWith('/') && !base.startsWith('//');
    const localDev =
      __DEV__ && /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?(\/|$)/i.test(base);
    if (!__DEV__ && !sameOriginWeb && !base.startsWith('https://')) {
      throw new Error('EXPO_PUBLIC_API_URL must use https:// in production builds.');
    }
    if (__DEV__ && !sameOriginWeb && !localDev && !base.startsWith('https://') && !base.startsWith('http://')) {
      throw new Error('EXPO_PUBLIC_API_URL must be an absolute http(s) URL or /api/v1.');
    }
    return base;
  }

  const protocol = __DEV__ ? 'http' : 'https';

  // Web dev talks to local backend directly; production web bundle is served by
  // `web-mobile/serve.mjs` which proxies `/api` to the backend.
  if (Platform.OS === 'web') {
    if (__DEV__) return 'http://localhost:8099/api/v1';
    if (typeof globalThis !== 'undefined' && (globalThis as any).location?.origin) {
      return `${(globalThis as any).location.origin}/api/v1`;
    }
    return '/api/v1';
  }

  const host =
    hostFromUri(Constants.expoConfig?.hostUri) ??
    hostFromUri((Constants as any).platform?.hostUri) ??
    hostFromUri((Constants as any).linkingUri) ??
    hostFromUri((Constants as any).experienceUrl);

  if (host) {
    return `${protocol}://${host}:8099/api/v1`;
  }

  // Android emulator alias for host machine loopback.
  if (Platform.OS === 'android') return `${protocol}://10.0.2.2:8099/api/v1`;

  if (__DEV__) {
    console.warn(
      '[config] Could not derive the dev host from Metro. API requests will go to ' +
        `${protocol}://127.0.0.1:8099/api/v1 and will fail on a physical device. Start with \`npx expo start --host lan\` or set EXPO_PUBLIC_API_URL.`,
    );
  }

  return `${protocol}://127.0.0.1:8099/api/v1`;
}

export const API_BASE = resolveApiBase();

export const CERTIFICATE_PINNING_NOTE =
  'Production builds must use HTTPS with valid TLS certificates. ' +
  'Self-signed certificates must be pinned via native modules.';