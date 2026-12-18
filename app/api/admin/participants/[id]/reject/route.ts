import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { participantDecisionSchema } from '@/lib/validation';
import type { Registration } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('registration:reject');
    const { id } = await context.params;
    const body = await parseJsonBody(request, participantDecisionSchema).catch(() => ({
      reason: undefined,
    }));
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('registrations')
      .select('*')
      .eq('user_id', id)
      .maybeSingle<Registration>();

    if (!existing) {
      throw new HttpError(404, 'REGISTRATION_NOT_FOUND', 'Participant registration not found.');
    }

    const { data: updated, error } = await admin
      .from('registrations')
      .update({
        verification_status: 'rejected',
        approved_by: ctx.userId,
        approved_at: new Date().toISOString(),
        rejection_reason: body.reason ?? 'Rejected by administrator.',
      })
      .eq('user_id', id)
      .select('*')
      .single<Registration>();

    if (error || !updated) {
      throw new HttpError(500, 'REJECT_FAILED', error?.message ?? 'Rejection failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      action: 'PARTICIPANT_REJECTED',
      entityType: 'registration',
      entityId: updated.id,
      previousValues: { verification_status: existing.verification_status },
      newValues: { verification_status: 'rejected', reason: updated.rejection_reason },
    });

    return ok({ registration: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
