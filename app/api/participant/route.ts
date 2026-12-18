import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant();
    return ok({
      user_id: ctx.userId,
      profile: ctx.profile,
      team: ctx.team,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
