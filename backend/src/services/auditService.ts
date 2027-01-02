import { IDataRepository } from '../repositories/types';
import { AuditEventRecord, UserWithDepartment } from '../types/domain';

export class AuditService {
  constructor(private readonly repo: IDataRepository) {}

  async record(input: {
    requestId: string | null;
    changeNo: string | null;
    actor: Pick<UserWithDepartment, 'id' | 'displayName' | 'roleTitle'> & {
      employeeCode?: string;
    } | null;
    action: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }): Promise<AuditEventRecord> {
    const enrichedMetadata = input.metadata
      ? {
          ...(input.actor?.employeeCode ? { actorEmployeeCode: input.actor.employeeCode } : {}),
          ...input.metadata
        }
      : input.actor?.employeeCode
      ? { actorEmployeeCode: input.actor.employeeCode }
      : null;

    return this.repo.createAuditEvent({
      requestId: input.requestId,
      changeNo: input.changeNo,
      actorId: input.actor?.id ?? null,
      actorName: input.actor?.displayName ?? 'System',
      actorRole: input.actor?.roleTitle ?? 'System',
      action: input.action,
      summary: input.summary,
      metadataJson: enrichedMetadata ? JSON.stringify(enrichedMetadata) : null
    });
  }

  async list(filter?: { requestId?: string; limit?: number }): Promise<AuditEventRecord[]> {
    return this.repo.listAuditEvents(filter);
  }
}
