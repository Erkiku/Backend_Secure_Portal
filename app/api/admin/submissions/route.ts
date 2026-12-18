import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    await requirePermission('submission:view_all');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const stageId = searchParams.get('stage_id');

    let query = admin
      .from('submissions')
      .select(`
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
      `)
      .order('submitted_at', { ascending: false });

    if (stageId) {
      query = query.eq('stage_id', stageId);
    }

    const { data, error } = await query;
    if (error) {
      throw new HttpError(500, 'SUBMISSIONS_FETCH_FAILED', error.message);
    }

    return ok({ submissions: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}
