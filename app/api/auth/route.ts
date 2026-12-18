import { ok } from '@/lib/http/response';

export async function GET() {
  return ok({
    endpoints: [
      'POST /api/auth/register',
      'POST /api/auth/login',
      'POST /api/auth/logout',
      'GET /api/auth/me',
      'GET /api/registration/status',
    ],
  });
}
