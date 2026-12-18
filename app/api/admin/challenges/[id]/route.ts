import { requirePermission } from '@/lib/auth';
import { broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { updateChallengeSchema } from '@/lib/validation';
import type { Challenge } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('challenge:publish');
    const { id } = await context.params;
    const input = await parseJsonBody(request, updateChallengeSchema);
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('challenges')
      .select('*')
      .eq('id', id)
      .single<Challenge>();

    if (!existing) {
      throw new HttpError(404, 'CHALLENGE_NOT_FOUND', 'Challenge not found.');
    }

    const becamePublished = !existing.is_published && input.is_published === true;
    const patch = {
      ...input,
      ...(becamePublished && !input.release_at
        ? { release_at: new Date().toISOString() }
        : {}),
    };

    const { data: updated, error } = await admin
      .from('challenges')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single<Challenge>();

    if (error || !updated) {
      throw new HttpError(500, 'CHALLENGE_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: existing.hackathon_id,
      action: becamePublished ? 'CHALLENGE_PUBLISHED' : 'CHALLENGE_UPDATED',
      entityType: 'challenge',
      entityId: id,
      previousValues: existing as unknown as Record<string, unknown>,
      newValues: input as Record<string, unknown>,
    });

    if (becamePublished) {
      await broadcastHackathonEvent(existing.hackathon_id, 'CHALLENGE_RELEASED', {
        challenge_id: updated.id,
        stage_id: updated.stage_id,
        title: updated.title,
      });
    }

    return ok({ challenge: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
