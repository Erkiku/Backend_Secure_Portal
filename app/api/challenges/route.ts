import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Challenge, Stage } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant();
    const admin = createAdminSupabaseClient();

    const hackathonId = ctx.team?.hackathon_id;
    let stageQuery = admin
      .from('stages')
      .select('*')
      .in('status', ['active', 'paused', 'completed'])
      .order('stage_number', { ascending: true });

    if (hackathonId) {
      stageQuery = stageQuery.eq('hackathon_id', hackathonId);
    }

    const { data: visibleStages, error: stageErr } = await stageQuery.returns<Stage[]>();
    if (stageErr) {
      throw new HttpError(500, 'STAGES_FETCH_FAILED', stageErr.message);
    }

    const stageIds = (visibleStages ?? []).map((s) => s.id);
    if (stageIds.length === 0) {
      return ok({ challenges: [] });
    }

    const nowIso = new Date().toISOString();
    const { data: challenges, error } = await admin
      .from('challenges')
      .select('*')
      .in('stage_id', stageIds)
      .eq('is_published', true)
      .or(`release_at.is.null,release_at.lte.${nowIso}`)
      .order('created_at', { ascending: true })
      .returns<Challenge[]>();

    if (error) {
      throw new HttpError(500, 'CHALLENGES_FETCH_FAILED', error.message);
    }

    return ok({ challenges: challenges ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}
