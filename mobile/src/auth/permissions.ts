import type { UserProfile } from '../api/types';

/** Action names, mirroring backend/app/seed.py `ACTION`. */
export type Action = 'view' | 'create' | 'edit' | 'approve' | 'export' | 'delete';

export const ACTIONS: Record<Action, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  approve: 'Approve',
  export: 'Export',
  delete: 'Delete',
};

/** Permission modules used by the mobile app. */
export const MODULES = [
  'Home',
  'Dashboard',
  'Orders',
  'Orders.Intel',
  'Planning',
  'Logistics',
  'Engineering',
  'Customers',
  'Employees',
  'Attendance',
  'Holidays',
  'Expenses',
  'Overtime',
  'Helpdesk',
  'Directory',
  'Approvals',
  'Notifications',
  'Reports',
  'Admin',
  'Analytics',
  'Robots',
  'Visits',
  'BuyerTracking',
  'Guests',
] as const;

export type Module = (typeof MODULES)[number];

export function can(user: UserProfile | null, module: string, action: Action): boolean {
  if (!user) return false;
  const key = `${module}:${action}`;
  return user.permissions.some((p) => {
    const [m, a] = p.split(':');
    return m === module && a === action;
  }) || user.permissions.includes(key);
}

export function canGrant(user: UserProfile | null, grant: string): boolean {
  const [module, action] = grant.split(':');
  if (!module || !action) return false;
  return can(user, module, action as Action);
}

export function hasModule(user: UserProfile | null, module: string): boolean {
  if (!user) return false;
  const prefix = `${module}:`;
  return user.permissions.some((p) => p.startsWith(prefix));
}

export function anyAction(user: UserProfile | null, module: string): boolean {
  return (
    can(user, module, 'view') ||
    can(user, module, 'create') ||
    can(user, module, 'edit') ||
    can(user, module, 'approve') ||
    can(user, module, 'export')
  );
}
