import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

/**
 * Biometric re-auth for returning sessions (FRS 5.3 / 19.8.5: PIN/biometric on
 * mobile for 24 h re-auth). Web has no local auth, so it reports unavailable.
 */
export const BIOMETRIC_KEY = 'manatec.biometric_enabled';
export const BIOMETRIC_AT_KEY = 'manatec.biometric_authenticated_at';
const BIOMETRIC_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function isBiometricAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const [hasHardware, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return Boolean(hasHardware && enrolled);
}

export async function authenticateBiometrics(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Authenticate to open Manatec Digital',
      fallbackLabel: 'Use passcode',
      disableDeviceFallback: false,
    });
    return result.success === true;
  } catch {
    return false;
  }
}

export function withinBiometricWindow(ts: number | null): boolean {
  if (!ts) return false;
  const elapsed = Date.now() - ts;
  return elapsed >= 0 && elapsed < BIOMETRIC_WINDOW_MS;
}
