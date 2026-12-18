import crypto from 'node:crypto';
import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { adminCreateTeamSchema } from '@/lib/validation';
import type { Hackathon, Team } from '@/types';

function generateTeamCode(): string {
  return `TEAM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function GET(request: Request) {
  try {
    await requirePermission('team:manage');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const hackathonId = searchParams.get('hackathon_id');

    let query = admin
      .from('teams')
      .select(
        `
        *,
        members:team_members (
          id,
          user_id,
          member_role,
          joined_at,
          profile:profiles!team_members_user_id_fkey (
            id,
            full_name,
            email,
            is_suspended
          )
        ),
        budget:team_ai_budgets (
          prompt_limit,
          prompts_used,
          updated_at
        )
      `
      )
      .order('created_at', { ascending: false });

    if (hackathonId) {
      query = query.eq('hackathon_id', hackathonId);
    }

    const { data, error } = await query;
    if (error) {
      throw new HttpError(500, 'TEAMS_FETCH_FAILED', error.message);
    }

    return ok({ teams: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('team:create');
    const input = await parseJsonBody(request, adminCreateTeamSchema);
    const admin = createAdminSupabaseClient();

    const { data: hackathon } = await admin
      .from('hackathons')
      .select('*')
      .eq('id', input.hackathon_id)
      .single<Hackathon>();

    if (!hackathon) {
      throw new HttpError(404, 'HACKATHON_NOT_FOUND', 'Hackathon not found.');
    }

    const uniqueUserIds = Array.from(new Set([input.leader_id, ...input.member_ids]));
    if (uniqueUserIds.length > hackathon.max_team_size) {
      throw new HttpError(
        400,
        'TEAM_SIZE_EXCEEDED',
        `Team size cannot exceed ${hackathon.max_team_size}.`
      );
    }

    const { data: existingMemberships } = await admin
      .from('team_members')
      .select('user_id')
      .in('user_id', uniqueUserIds);

    if (existingMemberships && existingMemberships.length > 0) {
      throw new HttpError(
        409,
        'USER_ALREADY_IN_TEAM',
        'One or more selected users already belong to a team.'
      );
    }

    const { data: team, error: teamError } = await admin
      .from('teams')
      .insert({
        hackathon_id: input.hackathon_id,
        team_name: input.team_name,
        team_code: generateTeamCode(),
        leader_id: input.leader_id,
        status: input.status,
      })
      .select('*')
      .single<Team>();

    if (teamError || !team) {
      throw new HttpError(500, 'TEAM_CREATE_FAILED', teamError?.message ?? 'Team creation failed.');
    }

    const memberRows = uniqueUserIds.map((uid) => ({
      team_id: team.id,
      user_id: uid,
      member_role: uid === input.leader_id ? 'leader' : 'member',
    }));

    const { error: membersError } = await admin.from('team_members').insert(memberRows);
    if (membersError) {
      throw new HttpError(500, 'TEAM_MEMBERS_FAILED', membersError.message);
    }

    const { error: budgetError } = await admin.from('team_ai_budgets').insert({
      team_id: team.id,
      hackathon_id: input.hackathon_id,
      prompt_limit: hackathon.default_prompt_limit ?? 20,
      prompts_used: 0,
    });

    if (budgetError) {
      throw new HttpError(500, 'TEAM_BUDGET_FAILED', budgetError.message);
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: input.hackathon_id,
      action: 'TEAM_CREATED',
      entityType: 'team',
      entityId: team.id,
      newValues: { team_name: team.team_name, member_count: uniqueUserIds.length },
    });

    return ok({ team }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
