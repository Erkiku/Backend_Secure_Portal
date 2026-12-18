import { requireApprovedParticipant } from '@/lib/auth';
import { calculateTimerSnapshot } from '@/lib/event';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { HackathonSettings, Stage } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant();
    const admin = createAdminSupabaseClient();

    let settingsQuery = admin.from('hackathon_settings').select('*');
    if (ctx.team?.hackathon_id) {
      settingsQuery = settingsQuery.eq('hackathon_id', ctx.team.hackathon_id);
    } else {
      settingsQuery = settingsQuery.order('updated_at', { ascending: false }).limit(1);
    }

    const { data: settings } = await settingsQuery.maybeSingle<HackathonSettings>();
    if (!settings) {
      return ok({
        global_event_status: 'DRAFT',
        ai_locked: false,
        stage: null,
        timer: calculateTimerSnapshot(null),
      });
    }

    let stage: Stage | null = null;
    if (settings.active_stage_id) {
      const { data } = await admin
        .from('stages')
        .select('*')
        .eq('id', settings.active_stage_id)
        .maybeSingle<Stage>();
      stage = data ?? null;
    }

    return ok({
      global_event_status: settings.global_event_status,
      ai_locked: settings.ai_locked,
      stage,
      timer: calculateTimerSnapshot(stage),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
