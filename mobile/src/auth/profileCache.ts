import AsyncStorage from '@react-native-async-storage/async-storage';

import type { UserProfile } from '../api/types';

/**
 * Last profile the server returned for the signed-in user. Lets a cold start
 * with no reachable API (LAN dropped, roadmap tablet off) enter the app with the
 * previous session instead of bouncing to the login screen. The server remains
 * the source of truth: every mutation still has to reach it, so a stale cache
 * only ever affects what is *shown*, never what is allowed.
 *
 * Stored in AsyncStorage (not SecureStore) because a profile with a long
 * permission list can exceed SecureStore's per-value size ceiling.
 */
const PROFILE_KEY = 'manatec.cached_profile';

export async function cacheProfile(profile: UserProfile): Promise<void> {
  try {
    await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // A failed cache write must never break sign-in.
  }
}

export async function readCachedProfile(): Promise<UserProfile | null> {
  try {
    const raw = await AsyncStorage.getItem(PROFILE_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

export async function clearCachedProfile(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PROFILE_KEY);
  } catch {
    // ignore
  }
}
