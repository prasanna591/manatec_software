import { ApiError } from '../src/api/client';
import { isConflict, isOffline, isSessionExpired, messageOf, missingPermission } from '../src/auth/session';

describe('session error mapping', () => {
  it('classifies auth/network/conflict errors', () => {
    expect(isSessionExpired(new ApiError(401, 'x'))).toBe(true);
    expect(isOffline(new ApiError(0, 'x', { code: 'NETWORK' }))).toBe(true);
    expect(isOffline(new ApiError(0, 'x', { code: 'TIMEOUT' }))).toBe(true);
    expect(isConflict(new ApiError(409, 'conflict'))).toBe(true);
  });

  it('extracts missing permission', () => {
    expect(missingPermission(new ApiError(403, 'no', { code: 'DENIED', requiredPermission: 'Leave:approve' }))).toBe('Leave:approve');
  });

  it('maps messages for UX states', () => {
    expect(messageOf(new ApiError(0, 'x', { code: 'NETWORK' }))).toMatch(/Offline/);
    expect(messageOf(new ApiError(401, 'x'))).toMatch(/session expired/i);
    expect(messageOf(new ApiError(409, 'Version mismatch'))).toMatch(/refresh/i);
  });
});
