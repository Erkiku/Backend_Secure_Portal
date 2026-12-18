import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { reviewViolationSchema } from '@/lib/validation';
import type { Violation } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('violation:review');
    const { id } = await context.params;
    const input = await parseJsonBody(request, reviewViolationSchema);
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('violations')
      .select('*')
      .eq('id', id)
      .single<Violation>();

    if (!existing) {
      throw new HttpError(404, 'VIOLATION_NOT_FOUND', 'Violation record not found.');
    }

    const { data: updated, error } = await admin
      .from('violations')
      .update({
        review_status: input.review_status,
        reviewed_by: ctx.userId,
      })
      .eq('id', id)
      .select('*')
      .single<Violation>();

    if (error || !updated) {
      throw new HttpError(500, 'VIOLATION_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      action: 'VIOLATION_REVIEWED',
      entityType: 'violation',
      entityId: id,
      previousValues: { review_status: existing.review_status },
      newValues: { review_status: input.review_status },
    });

    return ok({ violation: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
