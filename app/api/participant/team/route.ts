import crypto from 'node:crypto';
import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { participantTeamActionSchema } from '@/lib/validation';
import type { Hackathon, Team } from '@/types';

function generateInviteCode(): string {
  return `HACK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant();
    if (!ctx.team) {
      return ok({ team: null, members: [] });
    }

    const admin = createAdminSupabaseClient();
    const { data: members, error } = await admin
      .from('team_members')
      .select(`
        id,
        user_id,
        member_role,
        joined_at,
        profile:profiles!team_members_user_id_fkey (
          id,
          full_name,
          email,
          college
        )
      `)
      .eq('team_id', ctx.team.id);

    if (error) {
      throw new HttpError(500, 'TEAM_FETCH_FAILED', error.message);
    }

    return ok({ team: ctx.team, members: members ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant();
    if (ctx.team) {
      throw new HttpError(409, 'ALREADY_IN_TEAM', 'You already belong to a team.');
    }

    const input = await parseJsonBody(request, participantTeamActionSchema);
    const admin = createAdminSupabaseClient();

    if (input.action === 'create') {
      const { data: hackathon } = await admin
        .from('hackathons')
        .select('*')
        .eq('id', input.hackathon_id)
        .single<Hackathon>();

      if (!hackathon) {
        throw new HttpError(404, 'HACKATHON_NOT_FOUND', 'Hackathon not found.');
      }

      const { data: team, error: teamError } = await admin
        .from('teams')
        .insert({
          hackathon_id: input.hackathon_id,
          team_name: input.team_name,
          team_code: generateInviteCode(),
          leader_id: ctx.userId,
          status: 'approved',
        })
        .select('*')
        .single<Team>();

      if (teamError || !team) {
        throw new HttpError(500, 'TEAM_CREATE_FAILED', teamError?.message ?? 'Create failed.');
      }

      const [{ error: memberError }, { error: budgetError }] = await Promise.all([
        admin.from('team_members').insert({
          team_id: team.id,
          user_id: ctx.userId,
          member_role: 'leader',
        }),
        admin.from('team_ai_budgets').insert({
          team_id: team.id,
          hackathon_id: input.hackathon_id,
          prompt_limit: hackathon.default_prompt_limit ?? 20,
          prompts_used: 0,
        }),
      ]);

      if (memberError || budgetError) {
        throw new HttpError(
          500,
          'TEAM_SETUP_FAILED',
          memberError?.message ?? budgetError?.message ?? 'Setup failed.'
        );
      }

      return ok({ team }, 201);
    }

    // Join existing team by invite code
    const { data: targetTeam } = await admin
      .from('teams')
      .select('*')
      .eq('team_code', input.team_code.toUpperCase())
      .maybeSingle<Team>();

    if (!targetTeam) {
      throw new HttpError(404, 'INVALID_TEAM_CODE', 'No team matches the provided code.');
    }

    if (targetTeam.status !== 'approved' && targetTeam.status !== 'pending') {
      throw new HttpError(
        403,
        'TEAM_UNAVAILABLE',
        `Cannot join team with status "${targetTeam.status}".`
      );
    }

    const [{ data: hackathon }, { count: memberCount }] = await Promise.all([
      admin
        .from('hackathons')
        .select('max_team_size')
        .eq('id', targetTeam.hackathon_id)
        .single<Pick<Hackathon, 'max_team_size'>>(),
      admin
        .from('team_members')
        .select('*', { count: 'exact', head: true })
        .eq('team_id', targetTeam.id),
    ]);

    const maxSize = hackathon?.max_team_size ?? 4;
    if ((memberCount ?? 0) >= maxSize) {
      throw new HttpError(400, 'TEAM_FULL', `Team has reached its maximum size of ${maxSize}.`);
    }

    const { error: joinError } = await admin.from('team_members').insert({
      team_id: targetTeam.id,
      user_id: ctx.userId,
      member_role: 'member',
    });

    if (joinError) {
      throw new HttpError(500, 'JOIN_TEAM_FAILED', joinError.message);
    }

    return ok({ team: targetTeam }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
