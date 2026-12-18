import { requireAuth } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';

export async function GET() {
  try {
    const ctx = await requireAuth();
    if (!ctx.registration) {
      throw new HttpError(404, 'REGISTRATION_NOT_FOUND', 'No registration record found for user.');
    }

    return ok({
      verification_status: ctx.registration.verification_status,
      registration: ctx.registration,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
