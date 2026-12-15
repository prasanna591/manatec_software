import type { UserProfile } from '../src/api/types';
import { ACTIONS, anyAction, can, canGrant, hasModule } from '../src/auth/permissions';

const userWith = (permissions: string[]): UserProfile =>
  ({ permissions } as unknown as UserProfile);

describe('can', () => {
  it('grants an exact Module:action', () => {
    const u = userWith(['Reports:view', 'Reports:edit']);
    expect(can(u, 'Reports', 'view')).toBe(true);
    expect(can(u, 'Reports', 'edit')).toBe(true);
  });

  it('denies a different module or action', () => {
    const u = userWith(['Reports:view']);
    expect(can(u, 'Reports', 'edit')).toBe(false);
    expect(can(u, 'Admin', 'view')).toBe(false);
  });

  it('is false for a null user', () => {
    expect(can(null, 'Reports', 'view')).toBe(false);
  });

  it('does not treat a module prefix as a grant', () => {
    // "Reports" alone must not satisfy "Reports:view".
    expect(can(userWith(['Reports']), 'Reports', 'view')).toBe(false);
  });
});

describe('canGrant', () => {
  it('parses a full Module:action string', () => {
    expect(canGrant(userWith(['Visits:approve']), 'Visits:approve')).toBe(true);
    expect(canGrant(userWith(['Visits:approve']), 'Visits:edit')).toBe(false);
  });

  it('rejects a malformed grant', () => {
    expect(canGrant(userWith(['Visits:approve']), 'Visits')).toBe(false);
  });

  it('is false for a null user', () => {
    expect(canGrant(null, 'Visits:approve')).toBe(false);
  });
});

describe('hasModule', () => {
  it('is true when any action is held on the module', () => {
    expect(hasModule(userWith(['Reports:edit']), 'Reports')).toBe(true);
  });

  it('is false without the module or for a null user', () => {
    expect(hasModule(userWith(['Reports:edit']), 'Admin')).toBe(false);
    expect(hasModule(null, 'Reports')).toBe(false);
  });
});

describe('anyAction', () => {
  it('is true for any gated action', () => {
    expect(anyAction(userWith(['Reports:create']), 'Reports')).toBe(true);
  });

  it('ignores delete-only grants (delete is not part of anyAction)', () => {
    expect(anyAction(userWith(['Admin:delete']), 'Admin')).toBe(false);
  });
});

describe('ACTIONS', () => {
  it('labels every action id', () => {
    expect(ACTIONS.view).toBe('View');
    expect(ACTIONS.approve).toBe('Approve');
  });
});
