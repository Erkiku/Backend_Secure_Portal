import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { canModifyPostStartBudget } from '@/lib/permissions';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { adminTeamQuotaUpdateSchema } from '@/lib/validation';
import type { TeamAIBudget } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('ai:view_analytics');
    if (!canModifyPostStartBudget(ctx.profile.role)) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Only Super Admin can configure per-team AI prompt and token quotas.'
      );
    }

    const { id: teamId } = await context.params;
    const input = await parseJsonBody(request, adminTeamQuotaUpdateSchema);
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('team_ai_budgets')
      .select('*')
      .eq('team_id', teamId)
      .single<TeamAIBudget>();

    if (!existing) {
      throw new HttpError(404, 'TEAM_BUDGET_NOT_FOUND', 'Team AI budget not found.');
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.prompt_limit !== undefined) patch.prompt_limit = input.prompt_limit;
    if (input.token_limit !== undefined) patch.token_limit = input.token_limit;
    if (input.max_output_tokens_per_request !== undefined)
      patch.max_output_tokens_per_request = input.max_output_tokens_per_request;
    if (input.max_requests_per_minute !== undefined)
      patch.max_requests_per_minute = input.max_requests_per_minute;
    if (input.enabled !== undefined) patch.enabled = input.enabled;

    const { data: updated, error } = await admin
      .from('team_ai_budgets')
      .update(patch)
      .eq('team_id', teamId)
      .select('*')
      .single<TeamAIBudget>();

    if (error || !updated) {
      throw new HttpError(500, 'QUOTA_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: existing.hackathon_id,
      action: 'TEAM_AI_QUOTA_CONFIGURED',
      entityType: 'team_ai_budgets',
      entityId: teamId,
      previousValues: existing as unknown as Record<string, unknown>,
      newValues: { ...patch, reason: input.reason },
    });

    return ok({ budget: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
