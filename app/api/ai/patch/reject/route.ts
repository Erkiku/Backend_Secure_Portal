import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { aiPatchActionSchema } from '@/lib/validation';
import type { AIPatchProposal } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const input = await parseJsonBody(request, aiPatchActionSchema);
    const admin = createAdminSupabaseClient();

    const { data: proposal } = await admin
      .from('ai_patch_proposals')
      .select('*')
      .eq('id', input.proposal_id)
      .eq('team_id', ctx.team!.id)
      .maybeSingle<AIPatchProposal>();

    if (!proposal) {
      throw new HttpError(404, 'PATCH_NOT_FOUND', 'Patch proposal not found for your team.');
    }

    const { data: updated, error } = await admin
      .from('ai_patch_proposals')
      .update({
        status: 'rejected',
        reviewed_by: ctx.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', proposal.id)
      .select('*')
      .single<AIPatchProposal>();

    if (error || !updated) {
      throw new HttpError(500, 'PATCH_REJECT_FAILED', error?.message ?? 'Reject failed.');
    }

    return ok({ proposal: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
