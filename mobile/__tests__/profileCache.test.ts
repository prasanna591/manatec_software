jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { UserProfile } from '../src/api/types';
import { cacheProfile, clearCachedProfile, readCachedProfile } from '../src/auth/profileCache';

const profile = {
  id: 1,
  username: 'ravi',
  role: 'Technician',
  permissions: ['Tasks:view', 'Tasks:update'],
} as unknown as UserProfile;

describe('profileCache', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('round-trips a profile', async () => {
    await cacheProfile(profile);
    expect(await readCachedProfile()).toEqual(profile);
  });

  it('returns null when nothing is cached', async () => {
    expect(await readCachedProfile()).toBeNull();
  });

  it('clears the cached profile', async () => {
    await cacheProfile(profile);
    await clearCachedProfile();
    expect(await readCachedProfile()).toBeNull();
  });

  it('returns null on corrupt JSON instead of throwing', async () => {
    await AsyncStorage.setItem('manatec.cached_profile', '{not json');
    expect(await readCachedProfile()).toBeNull();
  });
});
