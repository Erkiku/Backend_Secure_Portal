import { requireAuth } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';
import { getPermissionsForRole } from '@/lib/permissions';

export async function GET() {
  try {
    const ctx = await requireAuth();
    return ok({
      user_id: ctx.userId,
      email: ctx.email,
      profile: ctx.profile,
      registration: ctx.registration,
      team: ctx.team,
      member_role: ctx.memberRole,
      permissions: getPermissionsForRole(ctx.profile.role),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
