import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    await requirePermission('judge:assign');
    const admin = createAdminSupabaseClient();

    const [{ data: judges, error: jErr }, { data: assignments, error: aErr }] =
      await Promise.all([
        admin
          .from('profiles')
          .select('id, full_name, email, college, created_at')
          .eq('role', 'judge')
          .order('created_at', { ascending: false }),
        admin
          .from('judge_assignments')
          .select('id, judge_id, submission_id, assigned_at'),
      ]);

    if (jErr || aErr) {
      throw new HttpError(
        500,
        'JUDGES_FETCH_FAILED',
        jErr?.message ?? aErr?.message ?? 'Fetch failed.'
      );
    }

    return ok({
      judges: judges ?? [],
      assignments: assignments ?? [],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
