import { z } from 'zod';
import { IntegrationRegistry } from '../integrations/registry';
import { IDataRepository } from '../repositories/types';
import {
  ApprovalMappingRecord,
  DepartmentRecord,
  MockPartRecord,
  SystemRole,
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

const createMockUserSchema = z.object({
  employeeCode: z.string().trim().min(2).max(30),
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  roleTitle: z.string().trim().min(2).max(80),
  systemRole: z.enum(['REQUESTER', 'MANAGER', 'HOD', 'GPS_TL_GL', 'GPS_DM', 'GPS_HOD', 'ADMIN']),
  departmentId: z.string().trim().min(1)
});

const upsertMockPartSchema = z.object({
  gpsPartNumber: z.string().trim().min(2).max(60),
  descriptionSpec: z.string().trim().min(2).max(240),
  category: z.string().trim().min(1).max(60).default('General'),
  defaultUnit: z.string().trim().min(1).max(20).default('Nos'),
  isActive: z.boolean().default(true)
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
    mockParts: MockPartRecord[];
  }> {
    const [departments, users, approvalMappings, mockParts] = await Promise.all([
      this.repo.listDepartments(),
      this.repo.listUsers(),
      this.repo.listApprovalMappings(),
      this.repo.listMockParts()
    ]);
    return { departments, users, approvalMappings, mockParts };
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
      action: 'MOCK_MAPPING_UPDATED',
      summary: `Updated mock approval mapping for ${dept.name} (Mgr: ${mgr.displayName}, HOD: ${hod.displayName}, GPS TL/GL: ${tlGlNames}, GPS DM: ${gpsDm.displayName}, GPS Manager/HOD: ${hodNames}).`
    });
    return updated;
  }

  async createMockUser(rawBody: unknown, actor: UserWithDepartment): Promise<UserWithDepartment> {
    const parsed = createMockUserSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'Invalid mock user input.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }
    const dept = await this.repo.getDepartmentById(parsed.data.departmentId);
    if (!dept) {
      throw new AppError(400, 'Department not found.', 'VALIDATION_ERROR', {
        departmentId: 'Selected department does not exist.'
      });
    }

    const created = await this.repo.createMockUser({
      employeeCode: parsed.data.employeeCode,
      displayName: parsed.data.displayName,
      email: parsed.data.email,
      roleTitle: parsed.data.roleTitle,
      systemRole: parsed.data.systemRole as SystemRole,
      departmentId: parsed.data.departmentId,
      isActive: true,
      isMockUser: true
    });

    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor,
      action: 'MOCK_USER_CREATED',
      summary: `Created development mock user ${created.displayName} (${created.employeeCode}).`
    });

    return created;
  }

  async upsertMockPart(rawBody: unknown, actor: UserWithDepartment): Promise<MockPartRecord> {
    const parsed = upsertMockPartSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'Invalid mock part input.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }

    const saved = await this.repo.upsertMockPart(parsed.data);
    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor,
      action: 'MOCK_PART_SAVED',
      summary: `Saved mock part ${saved.gpsPartNumber} (${saved.descriptionSpec}).`
    });
    return saved;
  }
}
