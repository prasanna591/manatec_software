// Provide a deterministic Metro host so importing the module resolves a LAN
// base (and does not emit the "could not derive host" dev warning).
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { hostUri: '192.168.1.20:8081' },
    platform: {},
    linkingUri: '',
    experienceUrl: '',
  },
}));

import { hostFromUri, resolveApiBase } from '../src/config';

describe('hostFromUri', () => {
  it('strips the scheme and the port', () => {
    expect(hostFromUri('exp://192.168.1.20:8081')).toBe('192.168.1.20');
    expect(hostFromUri('http://10.0.0.5:8099')).toBe('10.0.0.5');
  });

  it('handles a bare host:port with a trailing path', () => {
    expect(hostFromUri('192.168.1.20:8081/--/foo')).toBe('192.168.1.20');
  });

  it('unwraps IPv6 brackets', () => {
    expect(hostFromUri('exp://[fe80::1]:8081')).toBe('fe80::1');
  });

  it('rejects every loopback form so a device is never pointed at itself', () => {
    expect(hostFromUri('http://127.0.0.1:8081')).toBeNull();
    expect(hostFromUri('http://localhost:8081')).toBeNull();
    expect(hostFromUri('exp://[::1]:8081')).toBeNull();
  });

  it('rejects empty input', () => {
    expect(hostFromUri(undefined)).toBeNull();
    expect(hostFromUri(null)).toBeNull();
    expect(hostFromUri('')).toBeNull();
  });
});

describe('resolveApiBase', () => {
  const original = process.env.EXPO_PUBLIC_API_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = original;
  });

  it('prefers EXPO_PUBLIC_API_URL and trims a trailing slash', () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://example.test:9000/api/v1/';
    expect(resolveApiBase()).toBe('http://example.test:9000/api/v1');
  });
});
