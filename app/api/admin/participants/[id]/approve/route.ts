import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Registration } from '@/types';

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('registration:approve');
    const { id } = await context.params;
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
        verification_status: 'approved',
        approved_by: ctx.userId,
        approved_at: new Date().toISOString(),
        rejection_reason: null,
      })
      .eq('user_id', id)
      .select('*')
      .single<Registration>();

    if (error || !updated) {
      throw new HttpError(500, 'APPROVE_FAILED', error?.message ?? 'Approval failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      action: 'PARTICIPANT_APPROVED',
      entityType: 'registration',
      entityId: updated.id,
      previousValues: { verification_status: existing.verification_status },
      newValues: { verification_status: 'approved', user_id: id },
    });

    return ok({ registration: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
