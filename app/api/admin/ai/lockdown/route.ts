import { requirePermission } from '@/lib/auth';
import { broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { canReverseGlobalLockdown } from '@/lib/permissions';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { lockdownSchema } from '@/lib/validation';
import type { HackathonSettings } from '@/types';

export async function POST(request: Request) {
  try {
    const input = await parseJsonBody(request, lockdownSchema);
    const ctx = await requirePermission(
      input.unlock ? 'ai:emergency_unlock' : 'ai:trigger_lockdown'
    );

    if (input.unlock && !canReverseGlobalLockdown(ctx.profile.role)) {
      throw new HttpError(
        403,
        'LOCKDOWN_REVERSAL_FORBIDDEN',
        'Only Super Admin can perform emergency AI lockdown recovery.'
      );
    }

    const admin = createAdminSupabaseClient();
    const { data: settings } = await admin
      .from('hackathon_settings')
      .select('*')
      .eq('hackathon_id', input.hackathon_id)
      .single<HackathonSettings>();

    if (!settings) {
      throw new HttpError(404, 'SETTINGS_NOT_FOUND', 'Hackathon settings not found.');
    }

    if (input.unlock && settings.global_event_status === 'STAGE_3_ACTIVE') {
      throw new HttpError(
        409,
        'STAGE_3_LOCKDOWN_MANDATORY',
        'AI lockdown is mandatory during Stage 3 and cannot be unlocked.'
      );
    }

    const targetLocked = !input.unlock;
    const nowIso = new Date().toISOString();

    const { data: updated, error } = await admin
      .from('hackathon_settings')
      .update({
        ai_locked: targetLocked,
        ai_locked_at: targetLocked ? nowIso : null,
        ai_locked_by: targetLocked ? ctx.userId : null,
        updated_at: nowIso,
        updated_by: ctx.userId,
      })
      .eq('hackathon_id', input.hackathon_id)
      .select('*')
      .single<HackathonSettings>();

    if (error || !updated) {
      throw new HttpError(500, 'LOCKDOWN_UPDATE_FAILED', error?.message ?? 'Update failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: input.hackathon_id,
      action: targetLocked ? 'GLOBAL_AI_LOCKDOWN_ACTIVATED' : 'GLOBAL_AI_LOCKDOWN_EMERGENCY_UNLOCK',
      entityType: 'hackathon_settings',
      entityId: input.hackathon_id,
      previousValues: { ai_locked: settings.ai_locked },
      newValues: { ai_locked: targetLocked, reason: input.reason },
    });

    await broadcastHackathonEvent(input.hackathon_id, 'AI_LOCKDOWN_ACTIVATED', {
      locked: targetLocked,
      reason: input.reason,
    });

    return ok({ settings: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
