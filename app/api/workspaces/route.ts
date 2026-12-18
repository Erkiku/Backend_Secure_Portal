import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { provisionWorkspaceSchema } from '@/lib/validation';
import {
  listWorkspaceTree,
  provisionWorkspaceFiles,
  recordWorkspaceEvent,
} from '@/lib/workspace';
import type { Workspace } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const input = await parseJsonBody(request, provisionWorkspaceSchema);
    const admin = createAdminSupabaseClient();
    const team = ctx.team!;

    const { data: existing } = await admin
      .from('workspaces')
      .select('*')
      .eq('team_id', team.id)
      .maybeSingle<Workspace>();

    if (existing) {
      await provisionWorkspaceFiles(team.id, existing.runtime_template);
      const files = await listWorkspaceTree(team.id);
      return ok({ workspace: existing, files });
    }

    const storagePath = await provisionWorkspaceFiles(team.id, input.runtime_template);

    const { data: workspace, error } = await admin
      .from('workspaces')
      .insert({
        team_id: team.id,
        hackathon_id: team.hackathon_id,
        status: 'running',
        runtime_template: input.runtime_template,
        storage_id: `vol_${team.id.slice(0, 8)}`,
        container_id: `sandbox_${team.id.slice(0, 8)}`,
        is_read_only: false,
      })
      .select('*')
      .single<Workspace>();

    if (error || !workspace) {
      throw new HttpError(500, 'WORKSPACE_PROVISION_FAILED', error?.message ?? 'Provision failed.');
    }

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: team.id,
      userId: ctx.userId,
      eventType: 'provisioned',
      metadata: { runtime_template: input.runtime_template, storagePath },
    });

    const files = await listWorkspaceTree(team.id);
    return ok({ workspace, files }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
