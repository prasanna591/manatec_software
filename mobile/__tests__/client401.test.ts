jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { hostUri: '192.168.1.20:8081' },
    platform: {},
    linkingUri: '',
    experienceUrl: '',
  },
}));

import {
  api,
  setAccessToken,
  setRefreshToken,
  setUnauthorizedHandler,
} from '../src/api/client';

function unauthorized(): Response {
  return {
    status: 401,
    ok: false,
    statusText: 'Unauthorized',
    json: async () => ({}),
  } as Response;
}

describe('401 handling', () => {
  const originalFetch = globalThis.fetch;
  let onUnauthorized: jest.Mock;

  beforeEach(() => {
    // Opaque token: the client cannot read an expiry, so no proactive refresh.
    setAccessToken('opaque-access');
    setRefreshToken('refresh-1');
    onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
  });

  afterEach(() => {
    setAccessToken(null);
    setRefreshToken(null);
    setUnauthorizedHandler(null);
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('keeps the session when the refresh failed because the network is down', async () => {
    globalThis.fetch = jest.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/auth/me')) return unauthorized();
      if (url.includes('/auth/refresh')) throw new TypeError('Network request failed');
      throw new Error(`unexpected request ${url}`);
    }) as unknown as typeof fetch;

    await expect(api.me()).rejects.toThrow();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('drops the session when the refresh token is rejected', async () => {
    globalThis.fetch = jest.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/auth/me')) return unauthorized();
      if (url.includes('/auth/refresh')) return unauthorized();
      throw new Error(`unexpected request ${url}`);
    }) as unknown as typeof fetch;

    await expect(api.me()).rejects.toThrow();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('drops the session when there is no refresh token at all', async () => {
    setRefreshToken(null);
    globalThis.fetch = jest.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/auth/me')) return unauthorized();
      throw new Error(`unexpected request ${url}`);
    }) as unknown as typeof fetch;

    await expect(api.me()).rejects.toThrow();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
