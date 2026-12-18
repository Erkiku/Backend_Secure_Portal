import { describe, expect, it } from 'vitest';
import {
  ForbiddenError,
  assertPermission,
  canModifyPostStartBudget,
  canReverseGlobalLockdown,
  hasPermission,
  isAdminRole,
} from '@/lib/permissions';

describe('RBAC permissions (PRD Section 3)', () => {
  it('grants super_admin full control including emergency unlock and post-start budget', () => {
    expect(hasPermission('super_admin', 'hackathon:create')).toBe(true);
    expect(hasPermission('super_admin', 'ai:emergency_unlock')).toBe(true);
    expect(hasPermission('super_admin', 'ai:configure_budget_post_start')).toBe(true);
    expect(canReverseGlobalLockdown('super_admin')).toBe(true);
    expect(canModifyPostStartBudget('super_admin')).toBe(true);
    expect(isAdminRole('super_admin')).toBe(true);
  });

  it('prevents event_admin from reversing lockdown or modifying post-start budgets', () => {
    expect(hasPermission('event_admin', 'registration:approve')).toBe(true);
    expect(hasPermission('event_admin', 'ai:trigger_lockdown')).toBe(true);
    expect(hasPermission('event_admin', 'ai:emergency_unlock')).toBe(false);
    expect(hasPermission('event_admin', 'ai:configure_budget_post_start')).toBe(false);
    expect(canReverseGlobalLockdown('event_admin')).toBe(false);
    expect(canModifyPostStartBudget('event_admin')).toBe(false);
    expect(isAdminRole('event_admin')).toBe(true);
  });

  it('restricts judge to assigned submission viewing and scoring', () => {
    expect(hasPermission('judge', 'submission:view_assigned')).toBe(true);
    expect(hasPermission('judge', 'judge:score')).toBe(true);
    expect(hasPermission('judge', 'stage:transition')).toBe(false);
    expect(hasPermission('judge', 'ai:trigger_lockdown')).toBe(false);
    expect(isAdminRole('judge')).toBe(false);
  });

  it('restricts participant from all admin and judge actions', () => {
    expect(hasPermission('participant', 'ai:use_assistant')).toBe(true);
    expect(hasPermission('participant', 'submission:create')).toBe(true);
    expect(hasPermission('participant', 'registration:approve')).toBe(false);
    expect(hasPermission('participant', 'stage:transition')).toBe(false);
    expect(() => assertPermission('participant', 'ai:trigger_lockdown')).toThrow(ForbiddenError);
  });
});
