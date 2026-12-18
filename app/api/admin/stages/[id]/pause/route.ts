import { requirePermission } from '@/lib/auth';
import {
  assertValidEventTransition,
  broadcastHackathonEvent,
  calculateTimerSnapshot,
  getPausedStateForStage,
  recordAuditLog,
} from '@/lib/event';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Hackathon, Stage } from '@/types';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('stage:transition');
    const { id } = await context.params;
    const admin = createAdminSupabaseClient();

    const { data: stage } = await admin
      .from('stages')
      .select('*')
      .eq('id', id)
      .single<Stage>();

    if (!stage) {
      throw new HttpError(404, 'STAGE_NOT_FOUND', 'Stage not found.');
    }

    if (stage.status === 'paused') {
      return ok({
        idempotent: true,
        stage,
        timer: calculateTimerSnapshot(stage),
      });
    }

    if (stage.status !== 'active') {
      throw new HttpError(409, 'STAGE_NOT_ACTIVE', 'Only an active stage can be paused.');
    }

    const { data: hackathon } = await admin
      .from('hackathons')
      .select('*')
      .eq('id', stage.hackathon_id)
      .single<Hackathon>();

    if (!hackathon) {
      throw new HttpError(404, 'HACKATHON_NOT_FOUND', 'Hackathon not found.');
    }

    const pausedState = getPausedStateForStage(stage.stage_number);
    assertValidEventTransition(hackathon.status, pausedState);

    const snapshot = calculateTimerSnapshot(stage);
    const nowIso = new Date().toISOString();

    const { data: updatedStage, error } = await admin
      .from('stages')
      .update({
        status: 'paused',
        paused_at: nowIso,
        remaining_seconds_on_pause: snapshot.remaining_seconds,
      })
      .eq('id', stage.id)
      .select('*')
      .single<Stage>();

    if (error || !updatedStage) {
      throw new HttpError(500, 'STAGE_PAUSE_FAILED', error?.message ?? 'Pause failed.');
    }

    await Promise.all([
      admin
        .from('hackathons')
        .update({ status: pausedState })
        .eq('id', stage.hackathon_id),
      admin
        .from('hackathon_settings')
        .update({
          global_event_status: pausedState,
          updated_at: nowIso,
          updated_by: ctx.userId,
        })
        .eq('hackathon_id', stage.hackathon_id),
    ]);

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: stage.hackathon_id,
      action: `STAGE_${stage.stage_number}_PAUSED`,
      entityType: 'stage',
      entityId: stage.id,
      previousValues: { status: stage.status },
      newValues: {
        status: 'paused',
        remaining_seconds_on_pause: snapshot.remaining_seconds,
      },
    });

    await broadcastHackathonEvent(stage.hackathon_id, 'STAGE_PAUSED', {
      stage_id: stage.id,
      stage_number: stage.stage_number,
      remaining_seconds: snapshot.remaining_seconds,
    });

    return ok({
      idempotent: false,
      stage: updatedStage,
      timer: calculateTimerSnapshot(updatedStage),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
