import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    await requirePermission('violation:view');
    const admin = createAdminSupabaseClient();

    const [
      { data: violations, error: vErr },
      { data: workspaceEvents, error: wErr },
      { data: aiAnomalies, error: aErr },
      { data: auditLogs, error: lErr },
    ] = await Promise.all([
      admin
        .from('violations')
        .select(`
          *,
          profile:profiles!violations_user_id_fkey ( id, full_name, email ),
          team:teams!violations_team_id_fkey ( id, team_name )
        `)
        .order('created_at', { ascending: false })
        .limit(150),
      admin
        .from('workspace_events')
        .select(`
          *,
          profile:profiles!workspace_events_user_id_fkey ( id, full_name, email ),
          team:teams!workspace_events_team_id_fkey ( id, team_name )
        `)
        .order('created_at', { ascending: false })
        .limit(150),
      admin
        .from('ai_prompt_logs')
        .select(`
          *,
          profile:profiles!ai_prompt_logs_user_id_fkey ( id, full_name, email ),
          team:teams!ai_prompt_logs_team_id_fkey ( id, team_name )
        `)
        .in('status', ['rejected_lockdown', 'rejected_quota', 'failed', 'refunded'])
        .order('created_at', { ascending: false })
        .limit(100),
      admin
        .from('audit_logs')
        .select(`
          *,
          admin:profiles!audit_logs_admin_id_fkey ( id, full_name, email, role )
        `)
        .order('created_at', { ascending: false })
        .limit(150),
    ]);

    if (vErr || wErr || aErr || lErr) {
      throw new HttpError(
        500,
        'SECURITY_FEED_FAILED',
        vErr?.message ?? wErr?.message ?? aErr?.message ?? lErr?.message ?? 'Fetch failed.'
      );
    }

    return ok({
      violations: violations ?? [],
      workspace_events: workspaceEvents ?? [],
      ai_anomalies: aiAnomalies ?? [],
      audit_logs: auditLogs ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
