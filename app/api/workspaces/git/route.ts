import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, ok, parseJsonBody } from '@/lib/http/response';
import { gitCommitSchema } from '@/lib/validation';
import {
  commitWorkspaceGitChanges,
  getWorkspaceGitStatus,
  requireTeamWorkspace,
} from '@/lib/workspace';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    await requireTeamWorkspace(ctx.team!.id);
    const git = await getWorkspaceGitStatus(ctx.team!.id);
    return ok({ git });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, gitCommitSchema);

    const result = await commitWorkspaceGitChanges(
      ctx.team!.id,
      input.message,
      ctx.profile.full_name,
      ctx.email
    );
    const git = await getWorkspaceGitStatus(ctx.team!.id);

    return ok({ result, git });
  } catch (err) {
    return handleRouteError(err);
  }
}
