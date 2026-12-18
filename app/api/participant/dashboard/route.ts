import { requireApprovedParticipant } from '@/lib/auth';
import { calculateTimerSnapshot, isEventActiveForAI } from '@/lib/event';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type {
  Announcement,
  Challenge,
  Hackathon,
  HackathonSettings,
  Stage,
  TeamAIBudget,
} from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant();
    const admin = createAdminSupabaseClient();

    const hackathonId = ctx.team?.hackathon_id ?? null;
    const { data: hackathon } = hackathonId
      ? await admin
          .from('hackathons')
          .select('*')
          .eq('id', hackathonId)
          .maybeSingle<Hackathon>()
      : await admin
          .from('hackathons')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle<Hackathon>();

    if (!hackathon) {
      return ok({
        profile: ctx.profile,
        team: null,
        members: [],
        hackathon: null,
        settings: null,
        active_stage: null,
        timer: calculateTimerSnapshot(null),
        ai_budget: null,
        announcements: [],
        challenges: [],
      });
    }

    const [{ data: settings }, { data: announcements }] = await Promise.all([
      admin
        .from('hackathon_settings')
        .select('*')
        .eq('hackathon_id', hackathon.id)
        .maybeSingle<HackathonSettings>(),
      admin
        .from('announcements')
        .select('*')
        .eq('hackathon_id', hackathon.id)
        .order('created_at', { ascending: false })
        .limit(10)
        .returns<Announcement[]>(),
    ]);

    let activeStage: Stage | null = null;
    let challenges: Challenge[] = [];

    if (settings?.active_stage_id) {
      const { data: stageData } = await admin
        .from('stages')
        .select('*')
        .eq('id', settings.active_stage_id)
        .maybeSingle<Stage>();
      activeStage = stageData ?? null;

      if (activeStage) {
        const nowIso = new Date().toISOString();
        const { data: challengeData } = await admin
          .from('challenges')
          .select('*')
          .eq('stage_id', activeStage.id)
          .eq('is_published', true)
          .or(`release_at.is.null,release_at.lte.${nowIso}`)
          .order('created_at', { ascending: true })
          .returns<Challenge[]>();
        challenges = challengeData ?? [];
      }
    }

    let members: unknown[] = [];
    let aiBudget: {
      prompt_limit: number;
      prompts_used: number;
      prompts_remaining: number;
      ai_locked: boolean;
      ai_available: boolean;
    } | null = null;

    if (ctx.team) {
      const [{ data: teamMembers }, { data: budgetData }] = await Promise.all([
        admin
          .from('team_members')
          .select(`
            id,
            user_id,
            member_role,
            joined_at,
            profile:profiles!team_members_user_id_fkey (
              id,
              full_name,
              email
            )
          `)
          .eq('team_id', ctx.team.id),
        admin
          .from('team_ai_budgets')
          .select('*')
          .eq('team_id', ctx.team.id)
          .maybeSingle<TeamAIBudget>(),
      ]);

      members = teamMembers ?? [];
      const limit = budgetData?.prompt_limit ?? hackathon.default_prompt_limit;
      const used = budgetData?.prompts_used ?? 0;
      const aiLocked = Boolean(settings?.ai_locked);
      const aiAvailable =
        !aiLocked &&
        Boolean(settings && isEventActiveForAI(settings.global_event_status)) &&
        limit - used > 0;

      aiBudget = {
        prompt_limit: limit,
        prompts_used: used,
        prompts_remaining: Math.max(0, limit - used),
        ai_locked: aiLocked,
        ai_available: aiAvailable,
      };
    }

    return ok({
      profile: ctx.profile,
      team: ctx.team,
      members,
      hackathon,
      settings,
      active_stage: activeStage,
      timer: calculateTimerSnapshot(activeStage),
      ai_budget: aiBudget,
      announcements: announcements ?? [],
      challenges,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
