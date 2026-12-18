import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { aiPatchProposeSchema } from '@/lib/validation';
import { resolveSafeWorkspacePath } from '@/lib/workspace';
import type { AIPatchProposal } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from('ai_patch_proposals')
      .select('*')
      .eq('team_id', ctx.team!.id)
      .order('created_at', { ascending: false })
      .limit(30)
      .returns<AIPatchProposal[]>();

    if (error) {
      throw new HttpError(500, 'PATCH_LIST_FAILED', error.message);
    }

    return ok({ proposals: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const input = await parseJsonBody(request, aiPatchProposeSchema);
    const { normalizedRel } = resolveSafeWorkspacePath(ctx.team!.id, input.file_path);

    const admin = createAdminSupabaseClient();
    const { data: proposal, error } = await admin
      .from('ai_patch_proposals')
      .insert({
        team_id: ctx.team!.id,
        user_id: ctx.userId,
        request_id: input.request_id,
        file_path: normalizedRel,
        original_hash: input.original_hash ?? null,
        proposed_content: input.proposed_content,
        summary: input.summary ?? 'AI suggested patch (awaiting participant approval)',
        status: 'pending',
      })
      .select('*')
      .single<AIPatchProposal>();

    if (error || !proposal) {
      throw new HttpError(500, 'PATCH_CREATE_FAILED', error?.message ?? 'Create failed.');
    }

    return ok({ proposal }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
