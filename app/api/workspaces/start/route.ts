import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { recordWorkspaceEvent, requireTeamWorkspace } from '@/lib/workspace';
import type { Workspace } from '@/types';

export async function POST() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id);

    if (workspace.status === 'frozen' || workspace.is_read_only) {
      throw new HttpError(423, 'WORKSPACE_FROZEN', 'Frozen workspaces cannot be restarted.');
    }

    const admin = createAdminSupabaseClient();
    const { data: updated, error } = await admin
      .from('workspaces')
      .update({ status: 'running', last_active_at: new Date().toISOString() })
      .eq('id', workspace.id)
      .select('*')
      .single<Workspace>();

    if (error || !updated) {
      throw new HttpError(500, 'WORKSPACE_START_FAILED', error?.message ?? 'Start failed.');
    }

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'started',
    });

    return ok({ workspace: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
