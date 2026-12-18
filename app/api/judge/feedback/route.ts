import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { judgeFeedbackSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('judge:score');
    const input = await parseJsonBody(request, judgeFeedbackSchema);
    const admin = createAdminSupabaseClient();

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
        'You are not assigned to this submission.'
      );
    }

    const { data: existingScore } = await admin
      .from('judge_scores')
      .select('id')
      .eq('submission_id', input.submission_id)
      .eq('judge_id', ctx.userId)
      .maybeSingle();

    if (!existingScore) {
      const { data: created, error } = await admin
        .from('judge_scores')
        .insert({
          submission_id: input.submission_id,
          judge_id: ctx.userId,
          innovation_score: 0,
          code_quality_score: 0,
          problem_solving_score: 0,
          engineering_score: 0,
          prompt_efficiency_score: 0,
          total_score: 0,
          feedback: input.feedback,
          technical_observations: input.technical_observations ?? null,
        })
        .select('*')
        .single();

      if (error) {
        throw new HttpError(500, 'FEEDBACK_SAVE_FAILED', error.message);
      }
      return ok({ score: created }, 201);
    }

    const { data: updated, error } = await admin
      .from('judge_scores')
      .update({
        feedback: input.feedback,
        technical_observations: input.technical_observations ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingScore.id)
      .select('*')
      .single();

    if (error) {
      throw new HttpError(500, 'FEEDBACK_UPDATE_FAILED', error.message);
    }

    return ok({ score: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
