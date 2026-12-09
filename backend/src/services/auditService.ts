import { IDataRepository } from '../repositories/types';
import { AuditEventRecord, UserWithDepartment } from '../types/domain';

export class AuditService {
  constructor(private readonly repo: IDataRepository) {}

  async record(input: {
    requestId: string | null;
    changeNo: string | null;
    actor: Pick<UserWithDepartment, 'id' | 'displayName' | 'roleTitle'> | null;
    action: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }): Promise<AuditEventRecord> {
    return this.repo.createAuditEvent({
      requestId: input.requestId,
      changeNo: input.changeNo,
      actorId: input.actor?.id ?? null,
      actorName: input.actor?.displayName ?? 'System',
      actorRole: input.actor?.roleTitle ?? 'System',
      action: input.action,
      summary: input.summary,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : null
    });
  }

  async list(filter?: { requestId?: string }): Promise<AuditEventRecord[]> {
    return this.repo.listAuditEvents(filter);
  }
}
