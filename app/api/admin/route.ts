import { requirePermission } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';

export async function GET() {
  try {
    const ctx = await requirePermission('registration:view');
    return ok({
      role: ctx.profile.role,
      admin_id: ctx.userId,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
