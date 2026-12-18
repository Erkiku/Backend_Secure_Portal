import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError } from '@/lib/http/response';
import {
  buildWorkspaceZipBuffer,
  recordWorkspaceEvent,
  requireTeamWorkspace,
} from '@/lib/workspace';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id);

    const buffer = await buildWorkspaceZipBuffer(ctx.team!.id);

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'zip_exported',
      metadata: { bytes: buffer.byteLength },
    });

    const slug = ctx.team!.team_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${slug || 'workspace'}-project.zip"`,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
