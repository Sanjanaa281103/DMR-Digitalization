import { PrismaClient } from '@prisma/client';
import {
  SEED_APPROVAL_MAPPINGS,
  SEED_DEPARTMENTS,
  SEED_MOCK_PARTS,
  SEED_USERS
} from '../src/repositories/seedData';
import { WORKFLOW_STAGES } from '../src/types/domain';

const prisma = new PrismaClient();

async function main() {
  console.info('[SEED] Seeding development mock departments, users, approval mappings, and parts...');

  for (const dept of SEED_DEPARTMENTS) {
    await prisma.department.upsert({
      where: { code: dept.code },
      update: { name: dept.name, isGpsDepartment: dept.isGpsDepartment },
      create: dept
    });
  }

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
  }

  for (const mapping of SEED_APPROVAL_MAPPINGS) {
    await prisma.approvalMapping.upsert({
      where: { departmentId: mapping.departmentId },
      update: {
        deptManagerId: mapping.deptManagerId,
        deptHodId: mapping.deptHodId,
        gpsTlGlId: mapping.gpsTlGlId,
        gpsDmId: mapping.gpsDmId,
        gpsHodId: mapping.gpsHodId
      },
      create: mapping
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

  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const period = `${mm}${yy}`;
  const changeNo1 = `GPS${period}0001`;

  await prisma.changeNoCounter.upsert({
    where: { periodMmYy: period },
    update: {},
    create: { periodMmYy: period, lastSerial: 1 }
  });

  const existing = await prisma.changeRequest.findUnique({ where: { changeNo: changeNo1 } });
  if (!existing) {
    await prisma.changeRequest.create({
      data: {
        changeNo: changeNo1,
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
        requesterDepartmentName: 'Engine Assembly (Mock Dept)',
        requesterPicEmail: 'mock.requester.assy@example.invalid',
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
              status: 'PENDING'
            },
            {
              stageNumber: 2,
              stageName: WORKFLOW_STAGES[1].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[1].expectedRoleLabel,
              assignedApproverId: 'user-hod-assy',
              status: 'WAITING'
            },
            {
              stageNumber: 3,
              stageName: WORKFLOW_STAGES[2].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[2].expectedRoleLabel,
              assignedApproverId: 'user-gps-tlgl',
              status: 'WAITING'
            },
            {
              stageNumber: 4,
              stageName: WORKFLOW_STAGES[3].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[3].expectedRoleLabel,
              assignedApproverId: 'user-gps-dm',
              status: 'WAITING'
            },
            {
              stageNumber: 5,
              stageName: WORKFLOW_STAGES[4].stageName,
              expectedRoleLabel: WORKFLOW_STAGES[4].expectedRoleLabel,
              assignedApproverId: 'user-gps-hod',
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
