import { recordAuditLog } from '@/lib/event';
import { enforceRateLimit, handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { isAdminRole } from '@/lib/permissions';
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server';
import { loginSchema } from '@/lib/validation';
import type { Profile } from '@/types';

export async function POST(request: Request) {
  try {
    const ip = request.headers.get('x-forwarded-for') ?? 'unknown';
    enforceRateLimit(`login:${ip}`, 20, 60_000);

    const input = await parseJsonBody(request, loginSchema);
    const supabase = await createServerSupabaseClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    if (error || !data.user) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const admin = createAdminSupabaseClient();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .single<Profile>();

    if (profileError || !profile) {
      await supabase.auth.signOut();
      throw new HttpError(403, 'PROFILE_MISSING', 'User profile record not found.');
    }

    if (profile.is_suspended) {
      await supabase.auth.signOut();
      throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended.');
    }

    if (isAdminRole(profile.role)) {
      await recordAuditLog({
        adminId: profile.id,
        action: 'ADMIN_LOGIN',
        entityType: 'profile',
        entityId: profile.id,
        newValues: { role: profile.role },
      });
    }

    return ok({
      access_token: data.session?.access_token ?? null,
      user: {
        id: profile.id,
        email: profile.email,
        full_name: profile.full_name,
        role: profile.role,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
