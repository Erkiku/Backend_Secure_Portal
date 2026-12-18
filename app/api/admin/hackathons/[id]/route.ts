import { requirePermission } from '@/lib/auth';
import { assertValidEventTransition, broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { updateHackathonSchema } from '@/lib/validation';
import type { Hackathon } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('hackathon:configure');
    const { id } = await context.params;
    const input = await parseJsonBody(request, updateHackathonSchema);
    const admin = createAdminSupabaseClient();

    const { data: existing, error: fetchError } = await admin
      .from('hackathons')
      .select('*')
      .eq('id', id)
      .single<Hackathon>();

    if (fetchError || !existing) {
      throw new HttpError(404, 'HACKATHON_NOT_FOUND', 'Hackathon not found.');
    }

    if (input.status && input.status !== existing.status) {
      assertValidEventTransition(existing.status, input.status);
    }

    const { data: updated, error: updateError } = await admin
      .from('hackathons')
      .update(input)
      .eq('id', id)
      .select('*')
      .single<Hackathon>();

    if (updateError || !updated) {
      throw new HttpError(500, 'HACKATHON_UPDATE_FAILED', updateError?.message ?? 'Update failed.');
    }

    if (input.status) {
      const lockRequired = input.status === 'STAGE_3_ACTIVE' || input.status === 'COMPLETED';
      await admin
        .from('hackathon_settings')
        .update({
          global_event_status: input.status,
          ...(lockRequired
            ? {
                ai_locked: true,
                ai_locked_at: new Date().toISOString(),
                ai_locked_by: ctx.userId,
              }
            : {}),
          updated_by: ctx.userId,
          updated_at: new Date().toISOString(),
        })
        .eq('hackathon_id', id);

      if (lockRequired) {
        await broadcastHackathonEvent(id, 'AI_LOCKDOWN_ACTIVATED', {
          status: input.status,
        });
      }
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: id,
      action: 'HACKATHON_UPDATED',
      entityType: 'hackathon',
      entityId: id,
      previousValues: existing as unknown as Record<string, unknown>,
      newValues: input as Record<string, unknown>,
    });

    return ok({ hackathon: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
