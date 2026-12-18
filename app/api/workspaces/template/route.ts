import { z } from 'zod';
import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import {
  listWorkspaceTree,
  provisionWorkspaceFiles,
  recordWorkspaceEvent,
  requireTeamWorkspace,
} from '@/lib/workspace';
import type { Workspace } from '@/types';

const switchTemplateSchema = z.object({
  runtime_template: z.enum([
    'web-html',
    'node-express',
    'nextjs',
    'python-flask',
    'blank',
  ]),
  reset_files: z.boolean().optional().default(true),
});

export async function PATCH(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, switchTemplateSchema);

    await provisionWorkspaceFiles(ctx.team!.id, input.runtime_template, {
      resetExisting: input.reset_files,
    });

    const admin = createAdminSupabaseClient();
    const { data: updated, error } = await admin
      .from('workspaces')
      .update({
        runtime_template: input.runtime_template,
        last_active_at: new Date().toISOString(),
      })
      .eq('id', workspace.id)
      .select('*')
      .single<Workspace>();

    if (error || !updated) {
      throw new HttpError(500, 'TEMPLATE_SWITCH_FAILED', error?.message ?? 'Switch failed.');
    }

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'template_switched',
      metadata: {
        previous_template: workspace.runtime_template,
        new_template: input.runtime_template,
        reset_files: input.reset_files,
      },
    });

    const files = await listWorkspaceTree(ctx.team!.id);
    return ok({ workspace: updated, files });
  } catch (err) {
    return handleRouteError(err);
  }
}
