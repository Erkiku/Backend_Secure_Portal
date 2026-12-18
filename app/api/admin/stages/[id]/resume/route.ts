import { requirePermission } from '@/lib/auth';
import {
  assertValidEventTransition,
  broadcastHackathonEvent,
  calculateTimerSnapshot,
  computeResumedEndAt,
  getActiveStateForStage,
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

    if (stage.status === 'active') {
      return ok({
        idempotent: true,
        stage,
        timer: calculateTimerSnapshot(stage),
      });
    }

    if (stage.status !== 'paused') {
      throw new HttpError(409, 'STAGE_NOT_PAUSED', 'Only a paused stage can be resumed.');
    }

    const { data: hackathon } = await admin
      .from('hackathons')
      .select('*')
      .eq('id', stage.hackathon_id)
      .single<Hackathon>();

    if (!hackathon) {
      throw new HttpError(404, 'HACKATHON_NOT_FOUND', 'Hackathon not found.');
    }

    const activeState = getActiveStateForStage(stage.stage_number);
    assertValidEventTransition(hackathon.status, activeState);

    const newEndAt = computeResumedEndAt(
      stage.remaining_seconds_on_pause,
      stage.duration_minutes
    );
    const nowIso = new Date().toISOString();

    const { data: updatedStage, error } = await admin
      .from('stages')
      .update({
        status: 'active',
        end_at: newEndAt,
        paused_at: null,
        remaining_seconds_on_pause: null,
      })
      .eq('id', stage.id)
      .select('*')
      .single<Stage>();

    if (error || !updatedStage) {
      throw new HttpError(500, 'STAGE_RESUME_FAILED', error?.message ?? 'Resume failed.');
    }

    await Promise.all([
      admin
        .from('hackathons')
        .update({ status: activeState })
        .eq('id', stage.hackathon_id),
      admin
        .from('hackathon_settings')
        .update({
          global_event_status: activeState,
          updated_at: nowIso,
          updated_by: ctx.userId,
        })
        .eq('hackathon_id', stage.hackathon_id),
    ]);

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: stage.hackathon_id,
      action: `STAGE_${stage.stage_number}_RESUMED`,
      entityType: 'stage',
      entityId: stage.id,
      previousValues: { status: 'paused' },
      newValues: { status: 'active', end_at: newEndAt },
    });

    await broadcastHackathonEvent(stage.hackathon_id, 'STAGE_ACTIVATED', {
      stage_id: stage.id,
      stage_number: stage.stage_number,
      end_at: newEndAt,
      resumed: true,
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
