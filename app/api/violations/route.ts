import { requireApprovedParticipant } from '@/lib/auth';
import { enforceRateLimit, handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { reportViolationSchema } from '@/lib/validation';
import type { Hackathon, HackathonSettings, Violation } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant();
    enforceRateLimit(`violation:${ctx.userId}`, 30, 60_000);

    const input = await parseJsonBody(request, reportViolationSchema);
    const admin = createAdminSupabaseClient();

    const hackathonId = ctx.team?.hackathon_id ?? null;
    let activeStageId: string | null = null;
    let warningThreshold = 3;

    if (hackathonId) {
      const [{ data: settings }, { data: hackathon }] = await Promise.all([
        admin
          .from('hackathon_settings')
          .select('active_stage_id')
          .eq('hackathon_id', hackathonId)
          .maybeSingle<Pick<HackathonSettings, 'active_stage_id'>>(),
        admin
          .from('hackathons')
          .select('violation_warning_threshold')
          .eq('id', hackathonId)
          .maybeSingle<Pick<Hackathon, 'violation_warning_threshold'>>(),
      ]);
      activeStageId = settings?.active_stage_id ?? null;
      warningThreshold = hackathon?.violation_warning_threshold ?? 3;
    }

    const { count: priorCount } = await admin
      .from('violations')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', ctx.userId);

    const totalCount = (priorCount ?? 0) + 1;
    const reviewStatus = totalCount >= warningThreshold ? 'flagged' : 'warned';

    const { data: violation, error } = await admin
      .from('violations')
      .insert({
        user_id: ctx.userId,
        team_id: ctx.team?.id ?? null,
        violation_type: input.violation_type,
        event_stage_id: activeStageId,
        evidence_metadata: input.evidence_metadata,
        review_status: reviewStatus,
      })
      .select('*')
      .single<Violation>();

    if (error || !violation) {
      throw new HttpError(500, 'VIOLATION_RECORD_FAILED', error?.message ?? 'Record failed.');
    }

    return ok(
      {
        violation,
        violation_count: totalCount,
        warning_threshold: warningThreshold,
        escalation_level:
          totalCount === 1
            ? 'warning'
            : totalCount < warningThreshold
              ? 'final_warning'
              : 'flagged_for_review',
      },
      201
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
