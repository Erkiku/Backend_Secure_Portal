import { requirePermission } from '@/lib/auth';
import { isEventStarted, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { canModifyPostStartBudget } from '@/lib/permissions';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { adjustTeamBudgetSchema } from '@/lib/validation';
import type { Hackathon, TeamAIBudget } from '@/types';

export async function PATCH(request: Request) {
  try {
    const input = await parseJsonBody(request, adjustTeamBudgetSchema);
    const ctx = await requirePermission('ai:configure_budget_pre_event');
    const admin = createAdminSupabaseClient();

    const [{ data: hackathon }, { data: budget }] = await Promise.all([
      admin
        .from('hackathons')
        .select('*')
        .eq('id', input.hackathon_id)
        .single<Hackathon>(),
      admin
        .from('team_ai_budgets')
        .select('*')
        .eq('team_id', input.team_id)
        .eq('hackathon_id', input.hackathon_id)
        .single<TeamAIBudget>(),
    ]);

    if (!hackathon || !budget) {
      throw new HttpError(404, 'BUDGET_NOT_FOUND', 'Team AI budget record not found.');
    }

    if (isEventStarted(hackathon.status) && !canModifyPostStartBudget(ctx.profile.role)) {
      throw new HttpError(
        403,
        'SUPER_ADMIN_REQUIRED',
        'Once the event has started, only Super Admin can modify a team prompt budget.'
      );
    }

    const { data: updated, error } = await admin
      .from('team_ai_budgets')
      .update({
        prompt_limit: input.prompt_limit,
        updated_at: new Date().toISOString(),
      })
      .eq('team_id', input.team_id)
      .select('*')
      .single<TeamAIBudget>();

    if (error || !updated) {
      throw new HttpError(500, 'BUDGET_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: input.hackathon_id,
      action: 'TEAM_PROMPT_BUDGET_UPDATED',
      entityType: 'team_ai_budgets',
      entityId: input.team_id,
      previousValues: { prompt_limit: budget.prompt_limit },
      newValues: { prompt_limit: input.prompt_limit, reason: input.reason },
    });

    return ok({ budget: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
