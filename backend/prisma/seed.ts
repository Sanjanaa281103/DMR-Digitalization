import { PrismaClient } from '@prisma/client';
import { env, getRequiredDevTempPassword } from '../src/config/env';
import {
  SEED_APPROVAL_MAPPINGS,
  SEED_DEPARTMENTS,
  SEED_MOCK_PARTS,
  SEED_USERS
} from '../src/repositories/seedData';
import {
  DEFAULT_DROPDOWN_OPTIONS,
  MANAGED_DROPDOWN_FIELDS,
  normalizeDropdownOptionValue,
  WORKFLOW_STAGES
} from '../src/types/domain';
import { hashPasswordSync } from '../src/utils/passwordHash';

const prisma = new PrismaClient();

async function main() {
  if (
    env.NODE_ENV === 'production' ||
    env.DIRECTORY_ADAPTER === 'api' ||
    env.PART_MASTER_ADAPTER === 'api'
  ) {
    throw new Error(
      '[SEED] Refusing to seed mock development data when NODE_ENV=production or live API adapters are enabled.'
    );
  }
  console.info('[SEED] Seeding development mock departments, users, approval mappings, and parts...');

  for (const dept of SEED_DEPARTMENTS) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: { name: dept.name, isGpsDepartment: dept.isGpsDepartment },
      create: dept
    });
  }

  const tempPasswordHash = hashPasswordSync(getRequiredDevTempPassword());

  for (const user of SEED_USERS) {
    await prisma.user.upsert({
      where: { employeeCode: user.employeeCode },
      update: {
        displayName: user.displayName,
        email: user.email,
        roleTitle: user.roleTitle,
        systemRole: user.systemRole,
        departmentId: user.departmentId,
        isActive: user.isActive,
        isMockUser: user.isMockUser
      },
      create: user
    });

    await prisma.authCredential.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        employeeCode: user.employeeCode,
        passwordHash: tempPasswordHash,
        isActivated: false,
        activatedAt: null
      }
    });
  }

  for (const mapping of SEED_APPROVAL_MAPPINGS) {
    const gpsTlGlIds = mapping.gpsTlGlIds ?? [mapping.gpsTlGlId];
    const gpsHodIds = mapping.gpsHodIds ?? [mapping.gpsHodId];
    const stage3ApprovalPolicy = mapping.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY;
    const stage5ApprovalPolicy = mapping.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY;

    await prisma.approvalMapping.upsert({
      where: { departmentId: mapping.departmentId },
      update: {
        deptManagerId: mapping.deptManagerId,
        deptHodId: mapping.deptHodId,
        gpsTlGlId: mapping.gpsTlGlId,
        gpsTlGlIds,
        gpsDmId: mapping.gpsDmId,
        gpsHodId: mapping.gpsHodId,
        gpsHodIds,
        stage3ApprovalPolicy,
        stage5ApprovalPolicy
      },
      create: {
        id: mapping.id,
        departmentId: mapping.departmentId,
        deptManagerId: mapping.deptManagerId,
        deptHodId: mapping.deptHodId,
        gpsTlGlId: mapping.gpsTlGlId,
        gpsTlGlIds,
        gpsDmId: mapping.gpsDmId,
        gpsHodId: mapping.gpsHodId,
        gpsHodIds,
        stage3ApprovalPolicy,
        stage5ApprovalPolicy
      }
    });
  }

  for (const part of SEED_MOCK_PARTS) {
    await prisma.mockPart.upsert({
      where: { gpsPartNumber: part.gpsPartNumber },
      update: {
        descriptionSpec: part.descriptionSpec,
        category: part.category,
        defaultUnit: part.defaultUnit,
        isActive: part.isActive
      },
      create: part
    });
  }

  for (const fieldKey of MANAGED_DROPDOWN_FIELDS) {
    for (const value of DEFAULT_DROPDOWN_OPTIONS[fieldKey]) {
      const normalizedValue = normalizeDropdownOptionValue(value);
      await prisma.dropdownOption.upsert({
        where: { fieldKey_normalizedValue: { fieldKey, normalizedValue } },
        update: {},
        create: {
          fieldKey,
          value,
          normalizedValue,
          isActive: true
        }
      });
    }
  }

  const now = new Date();
  const existingCount = await prisma.changeRequest.count();
  if (existingCount === 0) {
    await prisma.changeRequest.create({
      data: {
        changeNo: null,
        status: 'IN_APPROVAL',
        currentStage: 1,
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'Sub-Assembly Station 01 (Mock)',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterId: 'user-req-assy',
        requesterDeptId: 'dept-assy',
        requesterDepartmentName: 'Engine Assembly',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        rejectionBehavior: 'stop',
        submittedAt: now,
        items: {
          create: [
            {
              slNo: 1,
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '10 Nos',
              proposedValue: '40 Nos',
              remarks: 'Sample minimum stock revision'
            }
          ]
        },
        approvalStages: {
          create: [
            {
              stageNumber: 1,
              stageName: WORKFLOW_STAGES[0].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[0].expectedRoleLabel,
              assignedApproverId: 'user-mgr-assy',
              assignedApproverIds: ['user-mgr-assy'],
              status: 'PENDING'
            },
            {
              stageNumber: 2,
              stageName: WORKFLOW_STAGES[1].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[1].expectedRoleLabel,
              assignedApproverId: 'user-hod-assy',
              assignedApproverIds: ['user-hod-assy'],
              status: 'WAITING'
            },
            {
              stageNumber: 3,
              stageName: WORKFLOW_STAGES[2].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[2].expectedRoleLabel,
              assignedApproverId: 'user-gps-tlgl',
              assignedApproverIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
              approvalPolicy: env.STAGE3_APPROVAL_POLICY,
              status: 'WAITING'
            },
            {
              stageNumber: 4,
              stageName: WORKFLOW_STAGES[3].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[3].expectedRoleLabel,
              assignedApproverId: 'user-gps-dm',
              assignedApproverIds: ['user-gps-dm'],
              status: 'WAITING'
            },
            {
              stageNumber: 5,
              stageName: WORKFLOW_STAGES[4].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[4].expectedRoleLabel,
              assignedApproverId: 'user-gps-hod',
              assignedApproverIds: ['user-gps-hod', 'user-gps-mgr'],
              approvalPolicy: env.STAGE5_APPROVAL_POLICY,
              status: 'WAITING'
            }
          ]
        }
      }
    });
  }

  console.info('[SEED] Done.');
}

main()
  .catch((e) => {
    console.error('[SEED] Failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
