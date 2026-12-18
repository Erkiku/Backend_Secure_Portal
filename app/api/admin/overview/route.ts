import { requirePermission } from '@/lib/auth';
import { calculateTimerSnapshot } from '@/lib/event';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Hackathon, HackathonSettings, Stage, TeamAIBudget } from '@/types';

export async function GET(request: Request) {
  try {
    await requirePermission('registration:view');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const requestedHackathonId = searchParams.get('hackathon_id');

    let hackathonQuery = admin.from('hackathons').select('*');
    if (requestedHackathonId) {
      hackathonQuery = hackathonQuery.eq('id', requestedHackathonId);
    } else {
      hackathonQuery = hackathonQuery.order('created_at', { ascending: false }).limit(1);
    }

    const { data: hackathon } = await hackathonQuery.maybeSingle<Hackathon>();

    const [
      { count: totalRegistrations },
      { count: approvedParticipants },
      { count: pendingRegistrations },
      { count: totalTeams },
      { count: activeTeams },
      { count: totalSubmissions },
      { count: violationCount },
      { count: totalWorkspaces },
      { count: runningWorkspaces },
    ] = await Promise.all([
      admin.from('registrations').select('*', { count: 'exact', head: true }),
      admin
        .from('registrations')
        .select('*', { count: 'exact', head: true })
        .eq('verification_status', 'approved'),
      admin
        .from('registrations')
        .select('*', { count: 'exact', head: true })
        .eq('verification_status', 'pending'),
      admin.from('teams').select('*', { count: 'exact', head: true }),
      admin
        .from('teams')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'approved'),
      admin.from('submissions').select('*', { count: 'exact', head: true }),
      admin.from('violations').select('*', { count: 'exact', head: true }),
      admin.from('workspaces').select('*', { count: 'exact', head: true }),
      admin
        .from('workspaces')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'running'),
    ]);

    let settings: HackathonSettings | null = null;
    let activeStage: Stage | null = null;
    let totalAiRequests = 0;
    let remainingPromptBalance = 0;
    let totalTokensUsed = 0;

    if (hackathon) {
      const [{ data: settingsData }, { data: budgets }] = await Promise.all([
        admin
          .from('hackathon_settings')
          .select('*')
          .eq('hackathon_id', hackathon.id)
          .maybeSingle<HackathonSettings>(),
        admin
          .from('team_ai_budgets')
          .select('*')
          .eq('hackathon_id', hackathon.id)
          .returns<TeamAIBudget[]>(),
      ]);

      settings = settingsData ?? null;
      if (settings?.active_stage_id) {
        const { data: stageData } = await admin
          .from('stages')
          .select('*')
          .eq('id', settings.active_stage_id)
          .maybeSingle<Stage>();
        activeStage = stageData ?? null;
      }

      for (const b of budgets ?? []) {
        totalAiRequests += b.prompts_used;
        remainingPromptBalance += Math.max(0, b.prompt_limit - b.prompts_used);
        totalTokensUsed += Number(b.tokens_used ?? 0);
      }
    }

    return ok({
      hackathon,
      settings,
      active_stage: activeStage,
      timer: calculateTimerSnapshot(activeStage),
      metrics: {
        total_registrations: totalRegistrations ?? 0,
        approved_participants: approvedParticipants ?? 0,
        pending_registrations: pendingRegistrations ?? 0,
        total_teams: totalTeams ?? 0,
        active_teams: activeTeams ?? 0,
        total_ai_requests: totalAiRequests,
        remaining_prompt_balance: remainingPromptBalance,
        total_tokens_used: totalTokensUsed,
        submission_count: totalSubmissions ?? 0,
        violation_count: violationCount ?? 0,
        total_workspaces: totalWorkspaces ?? 0,
        running_workspaces: runningWorkspaces ?? 0,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
