import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    const ctx = await requirePermission('submission:view_assigned');
    const admin = createAdminSupabaseClient();

    const { data: assignments, error } = await admin
      .from('judge_assignments')
      .select(`
        id,
        assigned_at,
        submission:submissions!judge_assignments_submission_id_fkey (
          *,
          team:teams!submissions_team_id_fkey (
            id,
            team_name,
            team_code
          ),
          stage:stages!submissions_stage_id_fkey (
            id,
            stage_number,
            title
          ),
          scores:judge_scores (*)
        )
      `)
      .eq('judge_id', ctx.userId)
      .order('assigned_at', { ascending: false });

    if (error) {
      throw new HttpError(500, 'JUDGE_SUBMISSIONS_FAILED', error.message);
    }

    const teamIds = Array.from(
      new Set(
        (assignments ?? [])
          .map((a) => {
            const sub = (Array.isArray(a.submission)
              ? a.submission[0]
              : a.submission) as unknown as { team_id?: string } | null;
            return sub?.team_id;
          })
          .filter((id): id is string => Boolean(id))
      )
    );

    const budgetMap = new Map<string, { prompts_used: number; prompt_limit: number }>();
    if (teamIds.length > 0) {
      const { data: budgets } = await admin
        .from('team_ai_budgets')
        .select('team_id, prompts_used, prompt_limit')
        .in('team_id', teamIds);

      for (const b of budgets ?? []) {
        budgetMap.set(b.team_id, {
          prompts_used: b.prompts_used,
          prompt_limit: b.prompt_limit,
        });
      }
    }

    const enriched = (assignments ?? []).map((a) => {
      const sub = (Array.isArray(a.submission)
        ? a.submission[0]
        : a.submission) as unknown as ({ team_id?: string } & Record<string, unknown>) | null;
      return {
        ...a,
        submission: sub
          ? {
              ...sub,
              budget: sub.team_id ? budgetMap.get(sub.team_id) ?? null : null,
            }
          : null,
      };
    });

    return ok({ assignments: enriched });
  } catch (err) {
    return handleRouteError(err);
  }
}
