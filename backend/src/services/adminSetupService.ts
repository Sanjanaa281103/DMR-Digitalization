import { z } from 'zod';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { IDataRepository } from '../repositories/types';
import {
  ApprovalMappingRecord,
  DepartmentRecord,
  UserWithDepartment
} from '../types/domain';
import { AppError } from '../utils/errors';
import { zodErrorsToFieldMap } from '../validators/requestSchemas';
import { AuditService } from './auditService';

const upsertMappingSchema = z
  .object({
    deptManagerId: z.string().trim().min(1),
    deptHodId: z.string().trim().min(1),
    gpsTlGlId: z.string().trim().optional(),
    gpsTlGlIds: z.array(z.string().trim().min(1)).optional(),
    gpsDmId: z.string().trim().min(1),
    gpsHodId: z.string().trim().optional(),
    gpsHodIds: z.array(z.string().trim().min(1)).optional(),
    stage3ApprovalPolicy: z.enum(['ANY_ONE', 'ALL_REQUIRED']).optional(),
    stage5ApprovalPolicy: z.enum(['ANY_ONE', 'ALL_REQUIRED']).optional()
  })
  .refine((v) => (v.gpsTlGlIds && v.gpsTlGlIds.length > 0) || Boolean(v.gpsTlGlId), {
    message: 'At least one GPS TL/GL approver is required.',
    path: ['gpsTlGlIds']
  })
  .refine((v) => (v.gpsHodIds && v.gpsHodIds.length > 0) || Boolean(v.gpsHodId), {
    message: 'At least one GPS Manager/HOD approver is required.',
    path: ['gpsHodIds']
  });

export class AdminSetupService {
  private readonly auditService: AuditService;

  constructor(
    private readonly repo: IDataRepository,
    private readonly integrations: IntegrationRegistry
  ) {
    this.auditService = new AuditService(repo);
  }

  async getSetupOverview(): Promise<{
    departments: DepartmentRecord[];
    users: UserWithDepartment[];
    approvalMappings: ApprovalMappingRecord[];
  }> {
    const [departments, users, approvalMappings] = await Promise.all([
      this.repo.listDepartments(),
      this.repo.listUsers(),
      this.repo.listApprovalMappings()
    ]);
    return { departments, users, approvalMappings };
  }

  async updateApprovalMapping(
    departmentId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ApprovalMappingRecord> {
    const parsed = upsertMappingSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'Invalid approval mapping input.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }
    const dept = await this.repo.getDepartmentById(departmentId);
    if (!dept) {
      throw new AppError(404, 'Department not found.', 'NOT_FOUND');
    }

    const tlGlIds = Array.from(
      new Set(
        (parsed.data.gpsTlGlIds && parsed.data.gpsTlGlIds.length > 0
          ? parsed.data.gpsTlGlIds
          : parsed.data.gpsTlGlId
          ? [parsed.data.gpsTlGlId]
          : []
        ).filter(Boolean)
      )
    );
    const hodIds = Array.from(
      new Set(
        (parsed.data.gpsHodIds && parsed.data.gpsHodIds.length > 0
          ? parsed.data.gpsHodIds
          : parsed.data.gpsHodId
          ? [parsed.data.gpsHodId]
          : []
        ).filter(Boolean)
      )
    );

    const [mgr, hod, gpsDm, tlGlUsers, hodUsers] = await Promise.all([
      this.repo.getUserById(parsed.data.deptManagerId),
      this.repo.getUserById(parsed.data.deptHodId),
      this.repo.getUserById(parsed.data.gpsDmId),
      Promise.all(tlGlIds.map((uid) => this.repo.getUserById(uid))),
      Promise.all(hodIds.map((uid) => this.repo.getUserById(uid)))
    ]);
    if (
      !mgr ||
      !mgr.isActive ||
      !hod ||
      !hod.isActive ||
      !gpsDm ||
      !gpsDm.isActive ||
      tlGlUsers.some((u) => !u || !u.isActive) ||
      hodUsers.some((u) => !u || !u.isActive)
    ) {
      throw new AppError(
        400,
        'One or more mapped approver users do not exist or are inactive.',
        'VALIDATION_ERROR'
      );
    }

    const updated = await this.integrations.approvalMapping.updateMapping(departmentId, {
      deptManagerId: parsed.data.deptManagerId,
      deptHodId: parsed.data.deptHodId,
      gpsTlGlId: tlGlIds[0],
      gpsTlGlIds: tlGlIds,
      gpsDmId: parsed.data.gpsDmId,
      gpsHodId: hodIds[0],
      gpsHodIds: hodIds,
      stage3ApprovalPolicy: parsed.data.stage3ApprovalPolicy,
      stage5ApprovalPolicy: parsed.data.stage5ApprovalPolicy
    });
    const tlGlNames = tlGlUsers.map((u) => u!.displayName).join(', ');
    const hodNames = hodUsers.map((u) => u!.displayName).join(', ');
    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor,
      action: 'APPROVAL_MAPPING_UPDATED',
      summary: `Updated approval mapping for ${dept.name} (Mgr: ${mgr.displayName}, HOD: ${hod.displayName}, GPS TL/GL: ${tlGlNames}, GPS DM: ${gpsDm.displayName}, GPS Manager/HOD: ${hodNames}).`
    });
    return updated;
  }
}
