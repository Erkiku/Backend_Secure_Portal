import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { UUID } from '@/types';

export async function recordWorkspaceEvent(input: {
  workspaceId: UUID;
  teamId: UUID;
  userId?: UUID | null;
  eventType: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = createAdminSupabaseClient();
    await admin.from('workspace_events').insert({
      workspace_id: input.workspaceId,
      team_id: input.teamId,
      user_id: input.userId ?? null,
      event_type: input.eventType,
      metadata: input.metadata ?? {},
    });
  } catch (err) {
    console.error('[WorkspaceEvent] Failed to record event:', err);
  }
}
