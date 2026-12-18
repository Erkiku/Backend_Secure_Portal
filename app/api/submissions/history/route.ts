import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from('submissions')
      .select(`
        *,
        stage:stages!submissions_stage_id_fkey (
          id,
          stage_number,
          title
        )
      `)
      .eq('team_id', ctx.team!.id)
      .order('submitted_at', { ascending: false });

    if (error) {
      throw new HttpError(500, 'SUBMISSION_HISTORY_FAILED', error.message);
    }

    return ok({ submissions: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}
