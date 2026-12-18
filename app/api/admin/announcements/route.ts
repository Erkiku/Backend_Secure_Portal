import { requirePermission } from '@/lib/auth';
import { broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { createAnnouncementSchema } from '@/lib/validation';
import type { Announcement } from '@/types';

export async function GET(request: Request) {
  try {
    await requirePermission('announcement:publish');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const hackathonId = searchParams.get('hackathon_id');

    let query = admin
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false });

    if (hackathonId) {
      query = query.eq('hackathon_id', hackathonId);
    }

    const { data, error } = await query.returns<Announcement[]>();
    if (error) {
      throw new HttpError(500, 'ANNOUNCEMENTS_FETCH_FAILED', error.message);
    }

    return ok({ announcements: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('announcement:publish');
    const input = await parseJsonBody(request, createAnnouncementSchema);
    const admin = createAdminSupabaseClient();

    const { data: announcement, error } = await admin
      .from('announcements')
      .insert({
        hackathon_id: input.hackathon_id,
        stage_id: input.stage_id ?? null,
        title: input.title,
        body: input.body,
        created_by: ctx.userId,
      })
      .select('*')
      .single<Announcement>();

    if (error || !announcement) {
      throw new HttpError(500, 'ANNOUNCEMENT_CREATE_FAILED', error?.message ?? 'Create failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: input.hackathon_id,
      action: 'ANNOUNCEMENT_PUBLISHED',
      entityType: 'announcement',
      entityId: announcement.id,
      newValues: { title: announcement.title },
    });

    await broadcastHackathonEvent(input.hackathon_id, 'ANNOUNCEMENT_PUBLISHED', {
      announcement,
    });

    return ok({ announcement }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
