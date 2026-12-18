import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    await requirePermission('audit:view');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit') ?? 100)));

    const { data, error } = await admin
      .from('audit_logs')
      .select(`
        *,
        admin:profiles!audit_logs_admin_id_fkey (
          id,
          full_name,
          email,
          role
        )
      `)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new HttpError(500, 'AUDIT_LOGS_FETCH_FAILED', error.message);
    }

    return ok({ audit_logs: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}
