import { requirePermission } from '@/lib/auth';
import { broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { adminManageTeamSchema } from '@/lib/validation';
import type { Hackathon, Team } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requirePermission('team:manage');
    const { id } = await context.params;
    const input = await parseJsonBody(request, adminManageTeamSchema);
    const admin = createAdminSupabaseClient();

    const { data: team } = await admin
      .from('teams')
      .select('*')
      .eq('id', id)
      .single<Team>();

    if (!team) {
      throw new HttpError(404, 'TEAM_NOT_FOUND', 'Team not found.');
    }

    if (input.add_member_id) {
      const [{ data: hackathon }, { count: currentCount }, { data: existing }] =
        await Promise.all([
          admin
            .from('hackathons')
            .select('max_team_size')
            .eq('id', team.hackathon_id)
            .single<Pick<Hackathon, 'max_team_size'>>(),
          admin
            .from('team_members')
            .select('*', { count: 'exact', head: true })
            .eq('team_id', id),
          admin
            .from('team_members')
            .select('id')
            .eq('user_id', input.add_member_id)
            .maybeSingle(),
        ]);

      if (existing) {
        throw new HttpError(409, 'USER_ALREADY_IN_TEAM', 'User is already in a team.');
      }

      const maxSize = hackathon?.max_team_size ?? 4;
      if ((currentCount ?? 0) >= maxSize) {
        throw new HttpError(400, 'TEAM_FULL', `Team has reached max size (${maxSize}).`);
      }

      const { error: addError } = await admin.from('team_members').insert({
        team_id: id,
        user_id: input.add_member_id,
        member_role: 'member',
      });

      if (addError) {
        throw new HttpError(500, 'ADD_MEMBER_FAILED', addError.message);
      }
    }

    if (input.remove_member_id) {
      if (input.remove_member_id === team.leader_id) {
        throw new HttpError(400, 'CANNOT_REMOVE_LEADER', 'Cannot remove the team leader.');
      }
      await admin
        .from('team_members')
        .delete()
        .eq('team_id', id)
        .eq('user_id', input.remove_member_id);
    }

    const patchFields: Partial<Team> = {};
    if (input.team_name) patchFields.team_name = input.team_name;
    if (input.status) patchFields.status = input.status;

    let updated = team;
    if (Object.keys(patchFields).length > 0) {
      const { data, error } = await admin
        .from('teams')
        .update(patchFields)
        .eq('id', id)
        .select('*')
        .single<Team>();

      if (error || !data) {
        throw new HttpError(500, 'TEAM_UPDATE_FAILED', error?.message ?? 'Update failed.');
      }
      updated = data;
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: team.hackathon_id,
      action: 'TEAM_UPDATED',
      entityType: 'team',
      entityId: id,
      previousValues: { status: team.status, team_name: team.team_name },
      newValues: input as Record<string, unknown>,
    });

    await broadcastHackathonEvent(team.hackathon_id, 'TEAM_STATUS_UPDATED', {
      team_id: id,
      status: updated.status,
    });

    return ok({ team: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
