import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { judgeScoreSchema } from '@/lib/validation';
import type { Hackathon, JudgeScore, Submission } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('judge:score');
    const input = await parseJsonBody(request, judgeScoreSchema);
    const admin = createAdminSupabaseClient();

    // Verify judge is assigned to this submission
    const { data: assignment } = await admin
      .from('judge_assignments')
      .select('id')
      .eq('judge_id', ctx.userId)
      .eq('submission_id', input.submission_id)
      .maybeSingle();

    if (!assignment) {
      throw new HttpError(
        403,
        'SUBMISSION_NOT_ASSIGNED',
        'You are not assigned to evaluate this submission.'
      );
    }

    const { data: submission } = await admin
      .from('submissions')
      .select('*')
      .eq('id', input.submission_id)
      .single<Submission>();

    if (!submission) {
      throw new HttpError(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.');
    }

    const { data: hackathon } = await admin
      .from('hackathons')
      .select('scoring_weights')
      .eq('id', submission.hackathon_id)
      .single<Pick<Hackathon, 'scoring_weights'>>();

    const weights = hackathon?.scoring_weights ?? {
      innovation: 20,
      code_quality: 20,
      problem_solving: 20,
      engineering_skills: 25,
      prompt_efficiency: 15,
    };

    const totalScore = Number(
      (
        (input.innovation_score * weights.innovation +
          input.code_quality_score * weights.code_quality +
          input.problem_solving_score * weights.problem_solving +
          input.engineering_score * weights.engineering_skills +
          input.prompt_efficiency_score * weights.prompt_efficiency) /
        100
      ).toFixed(2)
    );

    const { data: score, error } = await admin
      .from('judge_scores')
      .upsert(
        {
          submission_id: input.submission_id,
          judge_id: ctx.userId,
          innovation_score: input.innovation_score,
          code_quality_score: input.code_quality_score,
          problem_solving_score: input.problem_solving_score,
          engineering_score: input.engineering_score,
          prompt_efficiency_score: input.prompt_efficiency_score,
          feedback: input.feedback,
          technical_observations: input.technical_observations ?? null,
          recommendation: input.recommendation ?? null,
          total_score: totalScore,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'submission_id,judge_id' }
      )
      .select('*')
      .single<JudgeScore>();

    if (error || !score) {
      throw new HttpError(500, 'SCORE_SAVE_FAILED', error?.message ?? 'Save failed.');
    }

    await admin
      .from('submissions')
      .update({ submission_status: 'evaluated' })
      .eq('id', input.submission_id);

    return ok({ score }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
