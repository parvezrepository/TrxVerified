import type { AuditLog } from '@trxverified/shared';

export interface AuditLogEntryInput {
  entityType: string;
  entityId: string;
  previousStatus: string | null;
  newStatus: string;
  action: string;
  actorType: AuditLog['actor_type'];
  actorId: string;
  reason?: string | null;
}

/** Builds a normalized AuditLog payload for database persistence. */
export function buildAuditLogRecord(
  input: AuditLogEntryInput
): Omit<AuditLog, 'id' | 'created_at'> {
  return {
    entity_type: input.entityType,
    entity_id: input.entityId,
    previous_status: input.previousStatus,
    new_status: input.newStatus,
    action: input.action,
    actor_type: input.actorType,
    actor_id: input.actorId,
    reason: input.reason ?? null,
  };
}
