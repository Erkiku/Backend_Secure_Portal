import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { RealtimeBroadcastPayload, RealtimeEventType, UUID } from '@/types';

/**
 * Broadcasts live hackathon state changes via Supabase Realtime.
 * Note (PRD Section 11): Realtime events are notifications only;
 * backend APIs always enforce authoritative authorization and state.
 */
export async function broadcastHackathonEvent<T extends Record<string, unknown>>(
  hackathonId: UUID,
  event: RealtimeEventType,
  data: T
): Promise<void> {
  try {
    const admin = createAdminSupabaseClient();
    const channel = admin.channel(`hackathon:${hackathonId}`);

    const payload: RealtimeBroadcastPayload<T> = {
      event,
      hackathon_id: hackathonId,
      server_timestamp: new Date().toISOString(),
      data,
    };

    await channel.send({
      type: 'broadcast',
      event,
      payload,
    });

    await admin.removeChannel(channel);
  } catch (err) {
    console.error(`[Realtime] Failed to broadcast ${event}:`, err);
  }
}
