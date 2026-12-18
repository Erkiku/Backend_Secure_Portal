import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { HackathonSettings, TeamAIBudget } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();

    const [{ data: budget }, { data: settings }] = await Promise.all([
      admin
        .from('team_ai_budgets')
        .select('*')
        .eq('team_id', ctx.team!.id)
        .single<TeamAIBudget>(),
      admin
        .from('hackathon_settings')
        .select('*')
        .eq('hackathon_id', ctx.team!.hackathon_id)
        .single<HackathonSettings>(),
    ]);

    const limit = budget?.prompt_limit ?? 20;
    const used = budget?.prompts_used ?? 0;

    return ok({
      team_id: ctx.team!.id,
      prompt_limit: limit,
      prompts_used: used,
      prompts_remaining: Math.max(0, limit - used),
      ai_locked: settings?.ai_locked ?? false,
      global_event_status: settings?.global_event_status ?? 'DRAFT',
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
