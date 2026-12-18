import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { AIPromptLog } from '@/types';

export async function GET(request: Request) {
  try {
    await requirePermission('ai:view_analytics');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const hackathonId = searchParams.get('hackathon_id');

    let budgetsQuery = admin.from('team_ai_budgets').select(`
      *,
      team:teams!team_ai_budgets_team_id_fkey (
        id,
        team_name,
        team_code,
        status
      )
    `);

    let logsQuery = admin
      .from('ai_prompt_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (hackathonId) {
      budgetsQuery = budgetsQuery.eq('hackathon_id', hackathonId);
      logsQuery = logsQuery.eq('hackathon_id', hackathonId);
    }

    const [{ data: budgets, error: budgetErr }, { data: logs, error: logsErr }] =
      await Promise.all([budgetsQuery, logsQuery.returns<AIPromptLog[]>()]);

    if (budgetErr || logsErr) {
      throw new HttpError(
        500,
        'ANALYTICS_FETCH_FAILED',
        budgetErr?.message ?? logsErr?.message ?? 'Analytics error'
      );
    }

    const logList = logs ?? [];
    const summary = {
      total_logs: logList.length,
      completed: logList.filter((l) => l.status === 'completed').length,
      failed: logList.filter((l) => l.status === 'failed').length,
      refunded: logList.filter((l) => l.status === 'refunded').length,
      rejected_lockdown: logList.filter((l) => l.status === 'rejected_lockdown').length,
      rejected_quota: logList.filter((l) => l.status === 'rejected_quota').length,
    };

    return ok({
      team_budgets: budgets ?? [],
      summary,
      recent_logs: logList,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
