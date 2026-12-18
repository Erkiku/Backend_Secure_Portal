import { requirePermission } from '@/lib/auth';
import { broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Stage } from '@/types';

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

    if (stage.status === 'completed') {
      return ok({ idempotent: true, stage });
    }

    if (stage.status !== 'active' && stage.status !== 'paused') {
      throw new HttpError(
        409,
        'STAGE_CANNOT_COMPLETE',
        'Only an active or paused stage can be completed.'
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updatedStage, error } = await admin
      .from('stages')
      .update({
        status: 'completed',
        end_at: nowIso,
      })
      .eq('id', stage.id)
      .select('*')
      .single<Stage>();

    if (error || !updatedStage) {
      throw new HttpError(500, 'STAGE_COMPLETE_FAILED', error?.message ?? 'Complete failed.');
    }

    // Completing Stage 3 finalizes the entire hackathon and permanently locks AI + submissions
    if (stage.stage_number === 3) {
      await Promise.all([
        admin
          .from('hackathons')
          .update({ status: 'COMPLETED' })
          .eq('id', stage.hackathon_id),
        admin
          .from('hackathon_settings')
          .update({
            global_event_status: 'COMPLETED',
            ai_locked: true,
            updated_at: nowIso,
            updated_by: ctx.userId,
          })
          .eq('hackathon_id', stage.hackathon_id),
      ]);
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: stage.hackathon_id,
      action: `STAGE_${stage.stage_number}_COMPLETED`,
      entityType: 'stage',
      entityId: stage.id,
      previousValues: { status: stage.status },
      newValues: { status: 'completed' },
    });

    await broadcastHackathonEvent(stage.hackathon_id, 'STAGE_COMPLETED', {
      stage_id: stage.id,
      stage_number: stage.stage_number,
      event_completed: stage.stage_number === 3,
    });

    return ok({
      idempotent: false,
      stage: updatedStage,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
