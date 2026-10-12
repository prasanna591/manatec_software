import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';

/**
 * Bump when a persisted response shape changes so incompatible cache is
 * dropped on upgrade instead of being rehydrated.
 */
export const CACHE_BUSTER = 'v1';

/**
 * Disk cache for React Query results, so a screen that has loaded once shows
 * last-known data when the LAN drops (e.g. the shop floor tablet loses Wi-Fi).
 * Only successful queries are persisted; mutations are never replayed.
 */
export const asyncPersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: 'manatec.query-cache',
  throttleTime: 1000,
});
