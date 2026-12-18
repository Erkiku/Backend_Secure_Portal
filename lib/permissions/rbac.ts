import type { Permission, UserRole } from '@/types';

/**
 * Centralized Role-Based Access Control (RBAC) permission matrix.
 * Enforced exclusively on the backend. Frontend visibility is never trusted.
 */
const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  super_admin: new Set<Permission>([
    'hackathon:create',
    'hackathon:configure',
    'admin:create',
    'registration:view',
    'registration:approve',
    'registration:reject',
    'participant:suspend',
    'participant:restore',
    'team:create',
    'team:manage',
    'team:block',
    'stage:configure',
    'stage:transition',
    'challenge:publish',
    'ai:configure_budget_pre_event',
    'ai:configure_budget_post_start',
    'ai:view_analytics',
    'ai:trigger_lockdown',
    'ai:emergency_unlock',
    'violation:view',
    'violation:review',
    'submission:view_all',
    'judge:assign',
    'audit:view',
    'report:export',
    'announcement:publish',
  ]),

  event_admin: new Set<Permission>([
    'registration:view',
    'registration:approve',
    'registration:reject',
    'participant:suspend',
    'participant:restore',
    'team:create',
    'team:manage',
    'team:block',
    'stage:configure',
    'stage:transition',
    'challenge:publish',
    'ai:view_analytics',
    'ai:trigger_lockdown',
    'violation:view',
    'violation:review',
    'submission:view_all',
    'judge:assign',
    'audit:view',
    'report:export',
    'announcement:publish',
  ]),

  judge: new Set<Permission>([
    'submission:view_assigned',
    'judge:score',
  ]),

  participant: new Set<Permission>([
    'ai:use_assistant',
    'submission:create',
  ]),
};

export function getPermissionsForRole(role: UserRole): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function isAdminRole(role: UserRole): boolean {
  return role === 'super_admin' || role === 'event_admin';
}

export function canReverseGlobalLockdown(role: UserRole): boolean {
  return role === 'super_admin';
}

export function canModifyPostStartBudget(role: UserRole): boolean {
  return role === 'super_admin';
}

export class ForbiddenError extends Error {
  public readonly statusCode = 403;
  public readonly code = 'FORBIDDEN';

  constructor(message = 'You do not have permission to perform this action.') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export function assertPermission(role: UserRole, permission: Permission, customMessage?: string): void {
  if (!hasPermission(role, permission)) {
    throw new ForbiddenError(
      customMessage ?? `Role "${role}" lacks required permission "${permission}".`
    );
  }
}
