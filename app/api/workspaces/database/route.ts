import crypto from 'node:crypto';
import { requireApprovedParticipant } from '@/lib/auth';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { provisionDatabaseSchema } from '@/lib/validation';
import { recordWorkspaceEvent, requireTeamWorkspace } from '@/lib/workspace';
import type { DatabaseEngine, TeamDatabase } from '@/types';

const ENGINE_DEFAULTS: Record<DatabaseEngine, { host: string; port: number }> = {
  postgresql: { host: 'pg-isolated.internal', port: 5432 },
  mysql: { host: 'mysql-isolated.internal', port: 3306 },
  mongodb: { host: 'mongo-isolated.internal', port: 27017 },
};

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from('team_databases')
      .select('*')
      .eq('team_id', ctx.team!.id)
      .order('created_at', { ascending: true })
      .returns<TeamDatabase[]>();

    if (error) {
      throw new HttpError(500, 'DB_LIST_FAILED', error.message);
    }

    return ok({ databases: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const workspace = await requireTeamWorkspace(ctx.team!.id, { requireWritable: true });
    const input = await parseJsonBody(request, provisionDatabaseSchema);
    const admin = createAdminSupabaseClient();

    const shortTeam = ctx.team!.id.replace(/-/g, '').slice(0, 10);
    const defaults = ENGINE_DEFAULTS[input.engine];
    const secretRef = `secret://teams/${shortTeam}/${input.engine}/${crypto.randomBytes(4).toString('hex')}`;

    const { data: database, error } = await admin
      .from('team_databases')
      .upsert(
        {
          team_id: ctx.team!.id,
          engine: input.engine,
          database_name: `db_team_${shortTeam}`,
          username: `user_${shortTeam}`,
          secret_reference: secretRef,
          host: defaults.host,
          port: defaults.port,
          status: 'provisioned',
        },
        { onConflict: 'team_id,engine' }
      )
      .select('*')
      .single<TeamDatabase>();

    if (error || !database) {
      throw new HttpError(500, 'DB_PROVISION_FAILED', error?.message ?? 'Provision failed.');
    }

    await recordWorkspaceEvent({
      workspaceId: workspace.id,
      teamId: ctx.team!.id,
      userId: ctx.userId,
      eventType: 'database_provisioned',
      metadata: { engine: input.engine, database_name: database.database_name },
    });

    return ok({ database }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
