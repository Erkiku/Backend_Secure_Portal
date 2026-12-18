import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { HackathonSettings } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();
    const { data: settings } = await admin
      .from('hackathon_settings')
      .select('ai_locked, global_event_status')
      .eq('hackathon_id', ctx.team!.hackathon_id)
      .maybeSingle<Pick<HackathonSettings, 'ai_locked' | 'global_event_status'>>();

    return ok({
      ai_locked: settings?.ai_locked ?? false,
      global_event_status: settings?.global_event_status ?? 'DRAFT',
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
