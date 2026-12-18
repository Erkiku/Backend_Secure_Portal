import { z } from 'zod';
import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { recordWorkspaceEvent } from '@/lib/workspace';
import type { Workspace } from '@/types';

const workspaceAdminActionSchema = z.object({
  action: z.enum(['stop', 'start', 'freeze', 'unfreeze']),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('team:manage');
    const { id } = await context.params;
    const input = await parseJsonBody(request, workspaceAdminActionSchema);
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('workspaces')
      .select('*')
      .eq('id', id)
      .single<Workspace>();

    if (!existing) {
      throw new HttpError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
    }

    const patch: Partial<Workspace> =
      input.action === 'freeze'
        ? { status: 'frozen', is_read_only: true }
        : input.action === 'unfreeze'
          ? { status: 'running', is_read_only: false }
          : input.action === 'stop'
            ? { status: 'stopped' }
            : { status: 'running', is_read_only: false };

    const { data: updated, error } = await admin
      .from('workspaces')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single<Workspace>();

    if (error || !updated) {
      throw new HttpError(500, 'WORKSPACE_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await recordWorkspaceEvent({
      workspaceId: id,
      teamId: existing.team_id,
      userId: ctx.userId,
      eventType: `admin_${input.action}`,
    });

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: existing.hackathon_id,
      action: `WORKSPACE_${input.action.toUpperCase()}`,
      entityType: 'workspace',
      entityId: id,
      previousValues: { status: existing.status, is_read_only: existing.is_read_only },
      newValues: patch as Record<string, unknown>,
    });

    return ok({ workspace: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
