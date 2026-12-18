import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { listWorkspaceTree, provisionWorkspaceFiles } from '@/lib/workspace';
import type { Workspace } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();

    const { data: workspace } = await admin
      .from('workspaces')
      .select('*')
      .eq('team_id', ctx.team!.id)
      .maybeSingle<Workspace>();

    if (!workspace) {
      return ok({ workspace: null, files: [] });
    }

    await provisionWorkspaceFiles(ctx.team!.id, workspace.runtime_template);
    const files = await listWorkspaceTree(ctx.team!.id);

    return ok({ workspace, files });
  } catch (err) {
    return handleRouteError(err);
  }
}
