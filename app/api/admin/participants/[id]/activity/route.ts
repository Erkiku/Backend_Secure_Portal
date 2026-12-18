import { requirePermission } from '@/lib/auth';
import { handleRouteError, HttpError, ok } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { Profile, Registration, Team, Workspace } from '@/types';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission('registration:view');
    const { id: userId } = await context.params;
    const admin = createAdminSupabaseClient();

    const { data: profile } = await admin
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle<Profile>();

    if (!profile) {
      throw new HttpError(404, 'PARTICIPANT_NOT_FOUND', 'Participant profile not found.');
    }

    const [{ data: registration }, { data: membership }, { data: violations }, { data: aiLogs }] =
      await Promise.all([
        admin
          .from('registrations')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle<Registration>(),
        admin
          .from('team_members')
          .select('team_id, member_role')
          .eq('user_id', userId)
          .maybeSingle<{ team_id: string; member_role: string }>(),
        admin
          .from('violations')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(100),
        admin
          .from('ai_prompt_logs')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

    let team: Team | null = null;
    let workspace: Workspace | null = null;
    let workspaceEvents: unknown[] = [];
    let patchProposals: unknown[] = [];
    let submissions: unknown[] = [];

    if (membership?.team_id) {
      const [
        { data: teamData },
        { data: wsData },
        { data: evData },
        { data: patchData },
        { data: subData },
      ] = await Promise.all([
        admin.from('teams').select('*').eq('id', membership.team_id).maybeSingle<Team>(),
        admin
          .from('workspaces')
          .select('*')
          .eq('team_id', membership.team_id)
          .maybeSingle<Workspace>(),
        admin
          .from('workspace_events')
          .select('*')
          .eq('team_id', membership.team_id)
          .order('created_at', { ascending: false })
          .limit(100),
        admin
          .from('ai_patch_proposals')
          .select('*')
          .eq('team_id', membership.team_id)
          .order('created_at', { ascending: false })
          .limit(50),
        admin
          .from('submissions')
          .select('*, stage:stages!submissions_stage_id_fkey(stage_number, title)')
          .eq('team_id', membership.team_id)
          .order('submitted_at', { ascending: false }),
      ]);

      team = teamData ?? null;
      workspace = wsData ?? null;
      workspaceEvents = evData ?? [];
      patchProposals = patchData ?? [];
      submissions = subData ?? [];
    }

    return ok({
      profile,
      registration: registration ?? null,
      team,
      member_role: membership?.member_role ?? null,
      workspace,
      workspace_events: workspaceEvents,
      ai_prompt_logs: aiLogs ?? [],
      ai_patch_proposals: patchProposals,
      violations: violations ?? [],
      submissions,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
