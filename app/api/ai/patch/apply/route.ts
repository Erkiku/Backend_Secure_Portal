import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { aiPatchActionSchema } from '@/lib/validation';
import {
  readWorkspaceFile,
  recordWorkspaceEvent,
  requireTeamWorkspace,
  writeWorkspaceFile,
} from '@/lib/workspace';
import type { AIPatchProposal } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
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

    if (proposal.status !== 'pending') {
      throw new HttpError(
        409,
        'PATCH_ALREADY_REVIEWED',
        `Patch proposal is already "${proposal.status}".`
      );
    }

    // Stale file detection (PDF PRD Section 6)
    if (proposal.original_hash) {
      try {
        const existing = await readWorkspaceFile(ctx.team!.id, proposal.file_path);
        if (existing.hash !== proposal.original_hash) {
          await admin
            .from('ai_patch_proposals')
            .update({ status: 'stale' })
            .eq('id', proposal.id);
          throw new HttpError(
            409,
            'STALE_FILE_VERSION',
            'The file changed after this AI patch was proposed. Please re-generate or edit manually.'
          );
        }
      } catch (err) {
        if (err instanceof HttpError && err.code !== 'FILE_NOT_FOUND') {
          throw err;
        }
      }
    }

    const saved = await writeWorkspaceFile(
      ctx.team!.id,
      proposal.file_path,
      proposal.proposed_content
    );

    const { data: updatedProposal } = await admin
      .from('ai_patch_proposals')
      .update({
        status: 'approved',
        reviewed_by: ctx.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', proposal.id)
      .select('*')
      .single<AIPatchProposal>();

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'ai_patch_applied',
      metadata: { proposal_id: proposal.id, file_path: saved.path },
    });

    return ok({ proposal: updatedProposal, file: saved });
  } catch (err) {
    return handleRouteError(err);
  }
}
