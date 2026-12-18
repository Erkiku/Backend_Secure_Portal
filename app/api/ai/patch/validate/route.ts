import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { aiPatchActionSchema } from '@/lib/validation';
import { readWorkspaceFile, resolveSafeWorkspacePath } from '@/lib/workspace';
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

    const { normalizedRel } = resolveSafeWorkspacePath(ctx.team!.id, proposal.file_path);

    let currentHash: string | null = null;
    try {
      const current = await readWorkspaceFile(ctx.team!.id, normalizedRel);
      currentHash = current.hash;
    } catch {
      currentHash = null;
    }

    const isStale =
      Boolean(proposal.original_hash) &&
      currentHash !== null &&
      proposal.original_hash !== currentHash;

    return ok({
      valid: !isStale,
      stale: isStale,
      file_path: normalizedRel,
      current_hash: currentHash,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
