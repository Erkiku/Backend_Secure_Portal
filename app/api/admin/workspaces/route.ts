import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    await requirePermission('team:manage');
    const admin = createAdminSupabaseClient();

    const [{ data: workspaces, error: wsErr }, { data: events, error: evErr }] =
      await Promise.all([
        admin
          .from('workspaces')
          .select(`
            *,
            team:teams!workspaces_team_id_fkey (
              id,
              team_name,
              team_code,
              status
            )
          `)
          .order('updated_at', { ascending: false }),
        admin
          .from('workspace_events')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

    if (wsErr || evErr) {
      throw new HttpError(
        500,
        'WORKSPACES_FETCH_FAILED',
        wsErr?.message ?? evErr?.message ?? 'Fetch failed.'
      );
    }

    return ok({
      workspaces: workspaces ?? [],
      recent_events: events ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
