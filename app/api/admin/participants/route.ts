import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    await requirePermission('registration:view');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);

    const search = (searchParams.get('search') ?? '').trim().toLowerCase();
    const status = searchParams.get('status');
    const page = Math.max(1, Number(searchParams.get('page') ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize') ?? 25)));

    let query = admin
      .from('registrations')
      .select(
        `
        *,
        profile:profiles!registrations_user_id_fkey (
          id,
          full_name,
          email,
          phone,
          college,
          role,
          is_suspended,
          created_at
        )
      `,
        { count: 'exact' }
      )
      .order('created_at', { ascending: false });

    if (status) {
      query = query.eq('verification_status', status);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const { data, count, error } = await query.range(from, to);

    if (error) {
      throw new HttpError(500, 'PARTICIPANTS_FETCH_FAILED', error.message);
    }

    const filtered = (data ?? []).filter((row) => {
      if (!search) return true;
      const profile = row.profile as
        | { full_name?: string; email?: string }
        | null
        | undefined;
      return (
        (profile?.full_name ?? '').toLowerCase().includes(search) ||
        (profile?.email ?? '').toLowerCase().includes(search) ||
        String(row.registration_number ?? '').toLowerCase().includes(search) ||
        String(row.roll_number ?? '').toLowerCase().includes(search)
      );
    });

    return ok({
      participants: filtered,
      pagination: {
        page,
        pageSize,
        total: count ?? filtered.length,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
