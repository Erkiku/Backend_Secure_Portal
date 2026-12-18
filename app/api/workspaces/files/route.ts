import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import {
  createWorkspaceEntrySchema,
  renameWorkspaceEntrySchema,
  writeWorkspaceFileSchema,
} from '@/lib/validation';
import {
  createWorkspaceEntry,
  deleteWorkspaceEntry,
  listWorkspaceTree,
  readWorkspaceFile,
  recordWorkspaceEvent,
  renameWorkspaceEntry,
  requireTeamWorkspace,
  searchWorkspaceFiles,
  writeWorkspaceFile,
} from '@/lib/workspace';

export async function GET(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    await requireTeamWorkspace(ctx.team!.id);
    const { searchParams } = new URL(request.url);
    const filePath = searchParams.get('path');
    const searchQuery = searchParams.get('search');

    if (searchQuery !== null) {
      const matches = await searchWorkspaceFiles(ctx.team!.id, searchQuery);
      return ok({ matches });
    }

    if (filePath) {
      const file = await readWorkspaceFile(ctx.team!.id, filePath);
      return ok({ file });
    }

    const files = await listWorkspaceTree(ctx.team!.id);
    return ok({ files });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, writeWorkspaceFileSchema);

    const file = await writeWorkspaceFile(ctx.team!.id, input.path, input.content);
    const admin = createAdminSupabaseClient();
    await admin
      .from('workspaces')
      .update({ last_active_at: new Date().toISOString() })
      .eq('id', workspace.id);

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'file_saved',
      metadata: { path: file.path },
    });

    return ok({ file });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, createWorkspaceEntrySchema);

    const entry = await createWorkspaceEntry(
      ctx.team!.id,
      input.path,
      input.type,
      input.content
    );
    const files = await listWorkspaceTree(ctx.team!.id);

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'entry_created',
      metadata: entry,
    });

    return ok({ entry, files }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, renameWorkspaceEntrySchema);

    const renamed = await renameWorkspaceEntry(
      ctx.team!.id,
      input.old_path,
      input.new_path
    );
    const files = await listWorkspaceTree(ctx.team!.id);

    return ok({ renamed, files });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const { searchParams } = new URL(request.url);
    const targetPath = searchParams.get('path');

    if (!targetPath) {
      throw new HttpError(400, 'MISSING_PATH', 'Query param "path" is required.');
    }

    const deleted = await deleteWorkspaceEntry(ctx.team!.id, targetPath);
    const files = await listWorkspaceTree(ctx.team!.id);

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'file_deleted',
      metadata: deleted,
    });

    return ok({ deleted, files });
  } catch (err) {
    return handleRouteError(err);
  }
}
