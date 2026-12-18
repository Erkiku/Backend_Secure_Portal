import { describe, expect, it } from 'vitest';
import {
  assertValidEventTransition,
  calculateTimerSnapshot,
  computeResumedEndAt,
  getPausedStateForStage,
  isEventAcceptingSubmissions,
  isEventActiveForAI,
  isValidEventTransition,
} from '@/lib/event/state-machine';

describe('Global Event State Machine (PRD Section 8)', () => {
  it('enforces valid sequential stage transitions', () => {
    expect(isValidEventTransition('DRAFT', 'REGISTRATION_OPEN')).toBe(true);
    expect(isValidEventTransition('REGISTRATION_OPEN', 'READY')).toBe(true);
    expect(isValidEventTransition('READY', 'STAGE_1_ACTIVE')).toBe(true);
    expect(isValidEventTransition('STAGE_1_ACTIVE', 'STAGE_1_PAUSED')).toBe(true);
    expect(isValidEventTransition('STAGE_1_PAUSED', 'STAGE_1_ACTIVE')).toBe(true);
    expect(isValidEventTransition('STAGE_1_ACTIVE', 'STAGE_2_ACTIVE')).toBe(true);
    expect(isValidEventTransition('STAGE_2_ACTIVE', 'STAGE_3_ACTIVE')).toBe(true);
    expect(isValidEventTransition('STAGE_3_ACTIVE', 'COMPLETED')).toBe(true);
  });

  it('blocks skipping stages or reversing completed events', () => {
    expect(isValidEventTransition('READY', 'STAGE_2_ACTIVE')).toBe(false);
    expect(isValidEventTransition('STAGE_1_ACTIVE', 'STAGE_3_ACTIVE')).toBe(false);
    expect(isValidEventTransition('COMPLETED', 'STAGE_3_ACTIVE')).toBe(false);
    expect(() => assertValidEventTransition('STAGE_1_ACTIVE', 'STAGE_3_ACTIVE')).toThrow();
  });

  it('disables AI during Stage 3 and COMPLETED', () => {
    expect(isEventActiveForAI('STAGE_1_ACTIVE')).toBe(true);
    expect(isEventActiveForAI('STAGE_2_ACTIVE')).toBe(true);
    expect(isEventActiveForAI('STAGE_1_PAUSED')).toBe(false);
    expect(isEventActiveForAI('STAGE_3_ACTIVE')).toBe(false);
    expect(isEventActiveForAI('COMPLETED')).toBe(false);
  });

  it('allows submissions only during active stages', () => {
    expect(isEventAcceptingSubmissions('STAGE_1_ACTIVE')).toBe(true);
    expect(isEventAcceptingSubmissions('STAGE_3_ACTIVE')).toBe(true);
    expect(isEventAcceptingSubmissions('COMPLETED')).toBe(false);
    expect(isEventAcceptingSubmissions('DRAFT')).toBe(false);
  });

  it('prevents pausing Stage 3', () => {
    expect(() => getPausedStateForStage(3)).toThrow();
  });

  it('computes server-authoritative countdown and preserves pause duration', () => {
    const now = Date.UTC(2026, 11, 16, 12, 0, 0);
    const activeStage = {
      id: '11111111-1111-1111-1111-111111111111',
      stage_number: 1 as const,
      status: 'active' as const,
      start_at: new Date(now - 60_000).toISOString(),
      end_at: new Date(now + 120_000).toISOString(),
      remaining_seconds_on_pause: null,
    };

    const snap = calculateTimerSnapshot(activeStage, now);
    expect(snap.remaining_seconds).toBe(120);
    expect(snap.is_expired).toBe(false);

    const expiredSnap = calculateTimerSnapshot(activeStage, now + 180_000);
    expect(expiredSnap.remaining_seconds).toBe(0);
    expect(expiredSnap.is_expired).toBe(true);

    const pausedStage = {
      ...activeStage,
      status: 'paused' as const,
      remaining_seconds_on_pause: 95,
    };
    const pausedSnap = calculateTimerSnapshot(pausedStage, now + 500_000);
    expect(pausedSnap.remaining_seconds).toBe(95);
    expect(pausedSnap.is_expired).toBe(false);

    const resumedEndAt = computeResumedEndAt(95, 60, now);
    expect(new Date(resumedEndAt).getTime()).toBe(now + 95_000);
  });
});
