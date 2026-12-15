import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { API_BASE } from '../config';
import { getAccessToken } from './client';

/** Download an authenticated backend file to cache and open the share sheet. */
export async function downloadAndShare(path: string, fileName: string): Promise<void> {
  if (Platform.OS === 'web') {
    throw new Error('Downloads are available in the mobile app.');
  }
  const safeName = fileName.replace(/[^\w.\-]+/g, '_') || 'download';
  const uri = `${FileSystem.cacheDirectory}${safeName}`;
  const token = getAccessToken();
  const result = await FileSystem.downloadAsync(`${API_BASE}${path}`, uri, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Download failed (${result.status})`);
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { dialogTitle: fileName });
  }
}
