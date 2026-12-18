import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { participantSuspendSchema } from '@/lib/validation';
import type { Profile } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const body = await parseJsonBody(request, participantSuspendSchema);
    const ctx = await requirePermission(
      body.suspend ? 'participant:suspend' : 'participant:restore'
    );
    const { id } = await context.params;
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle<Profile>();

    if (!existing) {
      throw new HttpError(404, 'PARTICIPANT_NOT_FOUND', 'Participant profile not found.');
    }

    if (existing.role !== 'participant') {
      throw new HttpError(403, 'CANNOT_SUSPEND_NON_PARTICIPANT', 'Only participant accounts can be suspended via this endpoint.');
    }

    const { data: updated, error } = await admin
      .from('profiles')
      .update({
        is_suspended: body.suspend,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single<Profile>();

    if (error || !updated) {
      throw new HttpError(500, 'SUSPEND_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await admin
      .from('registrations')
      .update({
        verification_status: body.suspend ? 'suspended' : 'approved',
      })
      .eq('user_id', id);

    await recordAuditLog({
      adminId: ctx.userId,
      action: body.suspend ? 'PARTICIPANT_SUSPENDED' : 'PARTICIPANT_RESTORED',
      entityType: 'profile',
      entityId: id,
      previousValues: { is_suspended: existing.is_suspended },
      newValues: { is_suspended: body.suspend, reason: body.reason ?? null },
    });

    return ok({ profile: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
