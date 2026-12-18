import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type { UUID } from '@/types';

export interface AuditEntryInput {
  adminId: UUID;
  hackathonId?: UUID | null;
  action: string;
  entityType: string;
  entityId?: UUID | null;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

/**
 * Persists an immutable administrative audit record.
 * Audit records are protected from participant and ordinary admin deletion.
 */
export async function recordAuditLog(entry: AuditEntryInput): Promise<void> {
  const admin = createAdminSupabaseClient();

  const { error } = await admin.from('audit_logs').insert({
    admin_id: entry.adminId,
    hackathon_id: entry.hackathonId ?? null,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    previous_values: entry.previousValues ?? null,
    new_values: entry.newValues ?? null,
  });

  if (error) {
    console.error('[AuditLog] Failed to insert audit entry:', error.message);
  }
}
