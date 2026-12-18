import { isEventAcceptingSubmissions } from '@/lib/event';
import { HttpError } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { HackathonSettings, Workspace } from '@/types';

export async function requireTeamWorkspace(
  teamId: string,
  options?: { requireWritable?: boolean }
): Promise<Workspace> {
  const admin = createAdminSupabaseClient();

  const { data: workspace } = await admin
    .from('workspaces')
    .select('*')
    .eq('team_id', teamId)
    .maybeSingle<Workspace>();

  if (!workspace) {
    throw new HttpError(
      404,
      'WORKSPACE_NOT_PROVISIONED',
      'Your team has not provisioned a Cloud IDE workspace yet.'
    );
  }

  if (options?.requireWritable) {
    if (workspace.status === 'frozen' || workspace.is_read_only) {
      throw new HttpError(
        423,
        'WORKSPACE_READ_ONLY',
        'Workspace is frozen / read-only. Modifications are disabled.'
      );
    }
    if (workspace.status !== 'running') {
      throw new HttpError(
        409,
        'WORKSPACE_NOT_RUNNING',
        `Workspace status is "${workspace.status}". Start the workspace before editing or running commands.`
      );
    }

    const { data: settings } = await admin
      .from('hackathon_settings')
      .select('global_event_status')
      .eq('hackathon_id', workspace.hackathon_id)
      .maybeSingle<Pick<HackathonSettings, 'global_event_status'>>();

    if (
      settings &&
      (settings.global_event_status === 'COMPLETED' ||
        settings.global_event_status === 'STAGE_1_PAUSED' ||
        settings.global_event_status === 'STAGE_2_PAUSED')
    ) {
      throw new HttpError(
        423,
        'EVENT_WRITE_LOCKED',
        `Workspace writes are locked during event state "${settings.global_event_status}".`
      );
    }

    void isEventAcceptingSubmissions;
  }

  return workspace;
}
