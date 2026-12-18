import { requirePermission } from '@/lib/auth';
import {
  assertValidEventTransition,
  broadcastHackathonEvent,
  calculateTimerSnapshot,
  getActiveStateForStage,
  recordAuditLog,
} from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { activateStageSchema } from '@/lib/validation';
import type { Hackathon, Stage } from '@/types';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('stage:transition');
    const { id } = await context.params;
    const body = await parseJsonBody(request, activateStageSchema).catch(() => ({
      duration_minutes: undefined,
    }));
    const admin = createAdminSupabaseClient();

    const { data: stage } = await admin
      .from('stages')
      .select('*')
      .eq('id', id)
      .single<Stage>();

    if (!stage) {
      throw new HttpError(404, 'STAGE_NOT_FOUND', 'Stage not found.');
    }

    const { data: hackathon } = await admin
      .from('hackathons')
      .select('*')
      .eq('id', stage.hackathon_id)
      .single<Hackathon>();

    if (!hackathon) {
      throw new HttpError(404, 'HACKATHON_NOT_FOUND', 'Hackathon not found.');
    }

    const targetEventState = getActiveStateForStage(stage.stage_number);

    // Idempotent handling if admin double-clicks Start on an already-active stage
    if (stage.status === 'active' && hackathon.status === targetEventState) {
      return ok({
        idempotent: true,
        stage,
        timer: calculateTimerSnapshot(stage),
      });
    }

    assertValidEventTransition(hackathon.status, targetEventState);

    // Ensure preceding stage exists and no prior stage is left dangling
    if (stage.stage_number > 1) {
      const { data: prevStage } = await admin
        .from('stages')
        .select('*')
        .eq('hackathon_id', stage.hackathon_id)
        .eq('stage_number', stage.stage_number - 1)
        .maybeSingle<Stage>();

      if (!prevStage || prevStage.status === 'upcoming') {
        throw new HttpError(
          409,
          'PRECEDING_STAGE_INCOMPLETE',
          `Stage ${stage.stage_number - 1} must run before activating Stage ${stage.stage_number}.`
        );
      }
    }

    const durationMinutes = body.duration_minutes ?? stage.duration_minutes ?? 360;

    // Transactional PostgreSQL RPC handles completing prior stage, activating target stage,
    // updating hackathon_settings, and enforcing Stage 3 -> Global AI Lockdown.
    const { data: activatedStage, error: rpcError } = await admin.rpc(
      'activate_hackathon_stage',
      {
        p_stage_id: stage.id,
        p_admin_id: ctx.userId,
        p_duration_minutes: durationMinutes,
      }
    );

    if (rpcError) {
      throw new HttpError(500, 'STAGE_ACTIVATE_FAILED', rpcError.message);
    }

    const updatedStage = (
      Array.isArray(activatedStage) ? activatedStage[0] : activatedStage
    ) as Stage;

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: stage.hackathon_id,
      action:
        stage.stage_number === 3
          ? 'STAGE_3_ACTIVATED_WITH_AI_LOCKDOWN'
          : `STAGE_${stage.stage_number}_ACTIVATED`,
      entityType: 'stage',
      entityId: stage.id,
      previousValues: { event_status: hackathon.status, stage_status: stage.status },
      newValues: {
        event_status: targetEventState,
        stage_status: 'active',
        ai_locked: stage.stage_number === 3,
      },
    });

    if (stage.stage_number === 1 && hackathon.status === 'READY') {
      await broadcastHackathonEvent(stage.hackathon_id, 'HACKATHON_STARTED', {
        stage_id: stage.id,
        stage_number: stage.stage_number,
      });
    }

    await broadcastHackathonEvent(stage.hackathon_id, 'STAGE_ACTIVATED', {
      stage_id: stage.id,
      stage_number: stage.stage_number,
      end_at: updatedStage?.end_at ?? null,
    });

    if (stage.stage_number === 3) {
      await broadcastHackathonEvent(stage.hackathon_id, 'AI_LOCKDOWN_ACTIVATED', {
        triggered_by_stage: 3,
        locked: true,
      });
    }

    return ok({
      idempotent: false,
      stage: updatedStage,
      timer: calculateTimerSnapshot(updatedStage),
      ai_locked: stage.stage_number === 3,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
