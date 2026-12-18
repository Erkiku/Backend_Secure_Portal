import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    await requirePermission('violation:view');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    let query = admin
      .from('violations')
      .select(`
        *,
        profile:profiles!violations_user_id_fkey (
          id,
          full_name,
          email
        ),
        team:teams!violations_team_id_fkey (
          id,
          team_name
        )
      `)
      .order('created_at', { ascending: false })
      .limit(200);

    if (status) {
      query = query.eq('review_status', status);
    }

    const { data, error } = await query;
    if (error) {
      throw new HttpError(500, 'VIOLATIONS_FETCH_FAILED', error.message);
    }

    return ok({ violations: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}
