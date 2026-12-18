import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { assignJudgeSchema } from '@/lib/validation';
import type { Profile } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('judge:assign');
    const input = await parseJsonBody(request, assignJudgeSchema);
    const admin = createAdminSupabaseClient();

    const [{ data: judge }, { data: submission }] = await Promise.all([
      admin.from('profiles').select('*').eq('id', input.judge_id).maybeSingle<Profile>(),
      admin.from('submissions').select('id, hackathon_id').eq('id', input.submission_id).maybeSingle(),
    ]);

    if (!judge || judge.role !== 'judge') {
      throw new HttpError(400, 'INVALID_JUDGE', 'Target user is not a judge.');
    }
    if (!submission) {
      throw new HttpError(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.');
    }

    const { data: assignment, error } = await admin
      .from('judge_assignments')
      .upsert(
        {
          judge_id: input.judge_id,
          submission_id: input.submission_id,
          assigned_by: ctx.userId,
        },
        { onConflict: 'judge_id,submission_id' }
      )
      .select('*')
      .single();

    if (error || !assignment) {
      throw new HttpError(500, 'ASSIGN_FAILED', error?.message ?? 'Assignment failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: submission.hackathon_id,
      action: 'JUDGE_ASSIGNED',
      entityType: 'judge_assignment',
      entityId: assignment.id,
      newValues: { judge_id: input.judge_id, submission_id: input.submission_id },
    });

    return ok({ assignment }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
