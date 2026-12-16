import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

import { api } from './api/client';
import { IS_WEB } from './api/client';
import { storage } from './auth/storage';

const PUSH_TOKEN_KEY = 'manatec.push_token';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Manatec alerts',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });
}

async function fetchExpoToken(): Promise<string | null> {
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync(
      projectId && projectId !== 'REPLACE_WITH_EAS_PROJECT_ID' ? { projectId } : undefined,
    );
    return data;
  } catch {
    return null;
  }
}

/** Register only when permission was already granted (called on app start when signed in). */
export async function registerPushIfPermitted(): Promise<string | null> {
  if (IS_WEB) return null;
  try {
    const settings = await Notifications.getPermissionsAsync();
    if (settings.status !== 'granted') return null;
    await ensureAndroidChannel();
    const token = await fetchExpoToken();
    if (!token) return null;
    await api.registerPushToken(token, Platform.OS);
    await storage.set(PUSH_TOKEN_KEY, token).catch(() => undefined);
    return token;
  } catch {
    return null;
  }
}

/** Ask for permission (Profile toggle) and register the device token. */
export async function enablePushNotifications(): Promise<string | null> {
  if (IS_WEB) return null;
  const settings = await Notifications.getPermissionsAsync();
  let status = settings.status;
  if (status !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    status = requested.status;
  }
  if (status !== 'granted') return null;
  await ensureAndroidChannel();
  const token = await fetchExpoToken();
  if (!token) return null;
  await api.registerPushToken(token, Platform.OS);
  await storage.set(PUSH_TOKEN_KEY, token).catch(() => undefined);
  return token;
}

export async function disablePushNotifications(token: string | null): Promise<void> {
  if (IS_WEB) return;
  const resolved = token ?? await storage.get(PUSH_TOKEN_KEY);
  if (!resolved) return;
  try {
    await api.unregisterPushToken(resolved);
  } catch {
    // Best-effort: local toggle still reflects the user's choice.
  } finally {
    await storage.remove(PUSH_TOKEN_KEY).catch(() => undefined);
  }
}

export async function getStoredPushToken(): Promise<string | null> {
  return storage.get(PUSH_TOKEN_KEY);
}

export async function unregisterPushTokenOnSignOut(): Promise<void> {
  if (IS_WEB) return;
  const token = await storage.get(PUSH_TOKEN_KEY);
  if (!token) return;
  try {
    await api.unregisterPushToken(token);
  } catch {
    // best-effort
  } finally {
    await storage.remove(PUSH_TOKEN_KEY).catch(() => undefined);
  }
}

export async function pushPermissionGranted(): Promise<boolean> {
  if (IS_WEB) return false;
  const settings = await Notifications.getPermissionsAsync();
  return settings.status === 'granted';
}

/** Navigate when a push is tapped (wired in RootNavigator). */
export function onNotificationTap(handler: () => void): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener(() => handler());
  return () => subscription.remove();
}
