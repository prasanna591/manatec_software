import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Resolve the backend host.
 *
 * On a device/emulator `127.0.0.1` points at the device itself, so we reuse the
 * Metro host from `hostUri` (e.g. "192.168.1.20:8081") and swap in the API port.
 * On web the page and the API share the machine, and `hostUri` points at Metro —
 * so reusing it would send every request to the dev server instead of the API.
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
    // Production builds must use HTTPS — except web, which may use a
    // same-origin relative base (`/api/v1`) served by the web proxy.
    const sameOriginWeb =
      Platform.OS === 'web' && base.startsWith('/') && !base.startsWith('//');
    if (!__DEV__ && !sameOriginWeb && !base.startsWith('https://')) {
      throw new Error(
        'EXPO_PUBLIC_API_URL must use https:// in production builds.',
      );
    }
    return base;
  }

  const protocol = __DEV__ ? 'http' : 'https';

  // Production web is served by `web-mobile/serve.mjs`, which proxies `/api`
  // to the backend, so a same-origin relative base is correct there.
  if (Platform.OS === 'web') {
    return __DEV__ ? 'http://localhost:8099/api/v1' : '/api/v1';
  }

  const host =
    hostFromUri(Constants.expoConfig?.hostUri) ??
    hostFromUri(Constants.platform?.hostUri) ??
    hostFromUri(Constants.linkingUri) ??
    hostFromUri(Constants.experienceUrl);

  if (host) {
    const base = `${protocol}://${host}:8099/api/v1`;
    if (!__DEV__) {
      console.info(
        '[config] Using HTTPS for production API base: ' + base,
      );
    }
    return base;
  }

  // No usable Metro host. Inside the Android emulator `10.0.2.2` is an alias
  // for the host machine's loopback, while `127.0.0.1` would be the emulator
  // itself — so prefer the alias there. (Physical devices need `--host lan`
  // or EXPO_PUBLIC_API_URL.)
  if (Platform.OS === 'android') return `${protocol}://10.0.2.2:8099/api/v1`;

  if (__DEV__) {
    console.warn(
      '[config] Could not derive the dev host from Metro. API requests will go to ' +
        `${protocol}://127.0.0.1:8099/api/v1 and will fail on a physical device. Start the dev server with ` +
        '`npx expo start --host lan` or set EXPO_PUBLIC_API_URL=' +
        `${protocol}://<your-lan-ip>:8099/api/v1`,
    );
  }

  return `${protocol}://127.0.0.1:8099/api/v1`;
}

export const API_BASE = resolveApiBase();

/**
 * Certificate pinning note (production):
 * The X2008 biometric terminal and the Manatec API should both present
 * valid TLS certificates. For mobile, configure Expo's
 * `expo-build-properties` or use `expo-secure-store` with certificate
 * pinning via a custom OkHttp (Android) / NSURLSession (iOS) delegate
 * when the backend TLS certificate is not issued by a public CA.
 * See: https://docs.expo.dev/versions/latest/sdk/securestore/
 */
export const CERTIFICATE_PINNING_NOTE =
  'Production builds must use HTTPS with valid TLS certificates. ' +
  'Self-signed certificates must be pinned via native modules.';
