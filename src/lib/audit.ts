import { prisma } from './prisma';
import { clientIp } from './http';

/**
 * Pencatatan jejak audit. Sengaja fire-and-forget: kegagalan menulis log
 * tidak boleh membatalkan operasi bisnis yang sudah berhasil.
 */
export function writeAudit(params: {
  actorId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  metadata?: Record<string, unknown>;
  request?: Request;
}): void {
  void prisma.auditLog
    .create({
      data: {
        actorId: params.actorId ?? null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId == null ? null : String(params.entityId),
        metadata: (params.metadata ?? undefined) as never,
        ipAddress: params.request ? clientIp(params.request) : undefined,
      },
    })
    .catch((error) => console.error('[audit] gagal mencatat log:', error));
}
