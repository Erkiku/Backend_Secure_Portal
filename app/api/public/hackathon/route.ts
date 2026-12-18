import { calculateTimerSnapshot } from '@/lib/event';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Hackathon, HackathonSettings, Stage } from '@/types';

export async function GET() {
  try {
    const admin = createAdminSupabaseClient();

    const { data: hackathon } = await admin
      .from('hackathons')
      .select('id, title, description, status, timezone, max_team_size, default_prompt_limit, scoring_weights, created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<Partial<Hackathon> & { id: string; title: string; status: Hackathon['status'] }>();

    if (!hackathon) {
      return ok({
        hackathon: null,
        settings: null,
        stages: [],
        active_stage: null,
        timer: calculateTimerSnapshot(null),
        stats: { total_registrations: 0, total_teams: 0 },
      });
    }

    const [
      { data: settings },
      { data: stages },
      { count: totalRegistrations },
      { count: totalTeams },
    ] = await Promise.all([
      admin
        .from('hackathon_settings')
        .select('hackathon_id, active_stage_id, ai_locked, global_event_status, updated_at')
        .eq('hackathon_id', hackathon.id)
        .maybeSingle<Partial<HackathonSettings>>(),
      admin
        .from('stages')
        .select('id, hackathon_id, stage_number, title, description, duration_minutes, status, start_at, end_at')
        .eq('hackathon_id', hackathon.id)
        .order('stage_number', { ascending: true })
        .returns<Stage[]>(),
      admin.from('registrations').select('*', { count: 'exact', head: true }),
      admin
        .from('teams')
        .select('*', { count: 'exact', head: true })
        .eq('hackathon_id', hackathon.id),
    ]);

    const activeStage =
      (stages ?? []).find((s) => s.id === settings?.active_stage_id) ?? null;

    return ok({
      hackathon,
      settings: settings ?? null,
      stages: stages ?? [],
      active_stage: activeStage,
      timer: calculateTimerSnapshot(activeStage),
      stats: {
        total_registrations: totalRegistrations ?? 0,
        total_teams: totalTeams ?? 0,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
