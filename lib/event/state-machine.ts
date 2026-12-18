import { HttpError } from '@/lib/http/response';
import type { EventState, Stage, StageNumber, TimerSnapshot } from '@/types';

/**
 * Valid global event state transitions (PRD Section 8.1 & 8.2).
 * Stage 1 must precede Stage 2, and Stage 2 must precede Stage 3.
 */
const VALID_EVENT_TRANSITIONS: Record<EventState, ReadonlyArray<EventState>> = {
  DRAFT: ['REGISTRATION_OPEN', 'READY'],
  REGISTRATION_OPEN: ['READY', 'DRAFT'],
  READY: ['STAGE_1_ACTIVE'],
  STAGE_1_ACTIVE: ['STAGE_1_PAUSED', 'STAGE_2_ACTIVE'],
  STAGE_1_PAUSED: ['STAGE_1_ACTIVE', 'STAGE_2_ACTIVE'],
  STAGE_2_ACTIVE: ['STAGE_2_PAUSED', 'STAGE_3_ACTIVE'],
  STAGE_2_PAUSED: ['STAGE_2_ACTIVE', 'STAGE_3_ACTIVE'],
  STAGE_3_ACTIVE: ['COMPLETED'],
  COMPLETED: [],
};

export function isValidEventTransition(from: EventState, to: EventState): boolean {
  if (from === to) return true; // Idempotent guard
  return VALID_EVENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidEventTransition(from: EventState, to: EventState): void {
  if (!isValidEventTransition(from, to)) {
    throw new HttpError(
      409,
      'INVALID_STATE_TRANSITION',
      `Invalid hackathon state transition from "${from}" to "${to}".`
    );
  }
}

export function getActiveStateForStage(stageNumber: StageNumber): EventState {
  switch (stageNumber) {
    case 1:
      return 'STAGE_1_ACTIVE';
    case 2:
      return 'STAGE_2_ACTIVE';
    case 3:
      return 'STAGE_3_ACTIVE';
  }
}

export function getPausedStateForStage(stageNumber: StageNumber): EventState {
  switch (stageNumber) {
    case 1:
      return 'STAGE_1_PAUSED';
    case 2:
      return 'STAGE_2_PAUSED';
    case 3:
      throw new HttpError(
        409,
        'STAGE_3_CANNOT_PAUSE',
        'Stage 3 cannot be paused to bypass final lockdown rules.'
      );
  }
}

export function isEventActiveForAI(state: EventState): boolean {
  return state === 'STAGE_1_ACTIVE' || state === 'STAGE_2_ACTIVE';
}

export function isEventAcceptingSubmissions(state: EventState): boolean {
  return (
    state === 'STAGE_1_ACTIVE' ||
    state === 'STAGE_2_ACTIVE' ||
    state === 'STAGE_3_ACTIVE'
  );
}

export function isEventStarted(state: EventState): boolean {
  return (
    state !== 'DRAFT' &&
    state !== 'REGISTRATION_OPEN' &&
    state !== 'READY'
  );
}

/**
 * Computes server-authoritative remaining seconds for a stage.
 * Browser clocks are never trusted.
 */
export function calculateTimerSnapshot(
  stage: Pick<
    Stage,
    'id' | 'stage_number' | 'status' | 'start_at' | 'end_at' | 'remaining_seconds_on_pause'
  > | null,
  nowMs: number = Date.now()
): TimerSnapshot {
  const server_timestamp = new Date(nowMs).toISOString();

  if (!stage) {
    return {
      server_timestamp,
      stage_id: null,
      stage_number: null,
      stage_status: null,
      start_at: null,
      end_at: null,
      remaining_seconds: 0,
      is_expired: false,
    };
  }

  if (stage.status === 'paused') {
    const remaining = Math.max(0, stage.remaining_seconds_on_pause ?? 0);
    return {
      server_timestamp,
      stage_id: stage.id,
      stage_number: stage.stage_number,
      stage_status: stage.status,
      start_at: stage.start_at,
      end_at: stage.end_at,
      remaining_seconds: remaining,
      is_expired: remaining <= 0,
    };
  }

  if (stage.status === 'completed' || stage.status === 'upcoming' || !stage.end_at) {
    return {
      server_timestamp,
      stage_id: stage.id,
      stage_number: stage.stage_number,
      stage_status: stage.status,
      start_at: stage.start_at,
      end_at: stage.end_at,
      remaining_seconds: 0,
      is_expired: stage.status === 'completed',
    };
  }

  const endMs = new Date(stage.end_at).getTime();
  const remaining = Math.max(0, Math.floor((endMs - nowMs) / 1000));

  return {
    server_timestamp,
    stage_id: stage.id,
    stage_number: stage.stage_number,
    stage_status: stage.status,
    start_at: stage.start_at,
    end_at: stage.end_at,
    remaining_seconds: remaining,
    is_expired: nowMs >= endMs,
  };
}

export function computeResumedEndAt(
  remainingSecondsOnPause: number | null,
  fallbackDurationMinutes: number,
  nowMs: number = Date.now()
): string {
  const seconds =
    remainingSecondsOnPause !== null && remainingSecondsOnPause > 0
      ? remainingSecondsOnPause
      : fallbackDurationMinutes * 60;
  return new Date(nowMs + seconds * 1000).toISOString();
}
