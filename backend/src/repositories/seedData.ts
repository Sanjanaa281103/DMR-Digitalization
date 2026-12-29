import {
  ApprovalMappingRecord,
  DepartmentRecord,
  MockPartRecord,
  UserRecord
} from '../types/domain';

/**
 * DEVELOPMENT-ONLY MOCK EMPLOYEE DIRECTORY & SAMPLE CATALOG
 * Realistic fictional employee IDs, names, departments, and roles for local testing.
 * Uses RFC-2606 ".invalid" domain so no real company domain or email address is used.
 * Passwords are NEVER stored here; authentication credentials live separately in AuthCredentialRecord.
 */

export const SEED_DEPARTMENTS: DepartmentRecord[] = [
  {
    id: 'dept-assy',
    code: 'ASSY',
    name: 'Engine Assembly',
    isGpsDepartment: false
  },
  {
    id: 'dept-mach',
    code: 'MACH',
    name: 'Precision Machining',
    isGpsDepartment: false
  },
  {
    id: 'dept-gps',
    code: 'GPS',
    name: 'GPS Inventory & Planning',
    isGpsDepartment: true
  }
];

export const SEED_USERS: UserRecord[] = [
  {
    id: 'user-req-assy',
    employeeCode: 'EMP1001',
    displayName: 'Alex Carter',
    email: 'alex.carter@gps-demo.invalid',
    roleTitle: 'Production Engineer',
    systemRole: 'REQUESTER',
    departmentId: 'dept-assy',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-mgr-assy',
    employeeCode: 'EMP1002',
    displayName: 'Priya Nair',
    email: 'priya.nair@gps-demo.invalid',
    roleTitle: 'Department Manager (Assembly)',
    systemRole: 'MANAGER',
    departmentId: 'dept-assy',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-hod-assy',
    employeeCode: 'EMP1003',
    displayName: 'Kenji Takahashi',
    email: 'kenji.takahashi@gps-demo.invalid',
    roleTitle: 'Department HOD (Assembly)',
    systemRole: 'HOD',
    departmentId: 'dept-assy',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-req-mach',
    employeeCode: 'EMP2001',
    displayName: 'Elena Novak',
    email: 'elena.novak@gps-demo.invalid',
    roleTitle: 'Line Engineer (Machining)',
    systemRole: 'REQUESTER',
    departmentId: 'dept-mach',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-mgr-mach',
    employeeCode: 'EMP2002',
    displayName: 'Marcus Reed',
    email: 'marcus.reed@gps-demo.invalid',
    roleTitle: 'Department Manager (Machining)',
    systemRole: 'MANAGER',
    departmentId: 'dept-mach',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-hod-mach',
    employeeCode: 'EMP2003',
    displayName: 'Suresh Patel',
    email: 'suresh.patel@gps-demo.invalid',
    roleTitle: 'Department HOD (Machining)',
    systemRole: 'HOD',
    departmentId: 'dept-mach',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-gps-tlgl',
    employeeCode: 'EMP3001',
    displayName: 'Hana Sato',
    email: 'hana.sato@gps-demo.invalid',
    roleTitle: 'GPS Dept TL',
    systemRole: 'GPS_TL_GL',
    departmentId: 'dept-gps',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-gps-tlgl-2',
    employeeCode: 'EMP3004',
    displayName: 'Vikram Rao',
    email: 'vikram.rao@gps-demo.invalid',
    roleTitle: 'GPS Dept GL',
    systemRole: 'GPS_TL_GL',
    departmentId: 'dept-gps',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-gps-dm',
    employeeCode: 'EMP3002',
    displayName: 'Ravi Verma',
    email: 'ravi.verma@gps-demo.invalid',
    roleTitle: 'GPS Dept Deputy Manager (DM)',
    systemRole: 'GPS_DM',
    departmentId: 'dept-gps',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-gps-hod',
    employeeCode: 'EMP3003',
    displayName: 'Meera Kapoor',
    email: 'meera.kapoor@gps-demo.invalid',
    roleTitle: 'GPS Manager / HOD',
    systemRole: 'GPS_HOD',
    departmentId: 'dept-gps',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-gps-mgr',
    employeeCode: 'EMP3005',
    displayName: 'Ananya Iyer',
    email: 'ananya.iyer@gps-demo.invalid',
    roleTitle: 'GPS Manager',
    systemRole: 'GPS_HOD',
    departmentId: 'dept-gps',
    isActive: true,
    isMockUser: true
  },
  {
    id: 'user-admin-dev',
    employeeCode: 'EMP9001',
    displayName: 'David Chen',
    email: 'david.chen@gps-demo.invalid',
    roleTitle: 'Development Setup Administrator',
    systemRole: 'ADMIN',
    departmentId: 'dept-gps',
    isActive: true,
    isMockUser: true
  }
];

export const SEED_APPROVAL_MAPPINGS: Omit<ApprovalMappingRecord, 'updatedAt'>[] = [
  {
    id: 'map-assy',
    departmentId: 'dept-assy',
    deptManagerId: 'user-mgr-assy',
    deptHodId: 'user-hod-assy',
    gpsTlGlId: 'user-gps-tlgl',
    gpsTlGlIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
    gpsDmId: 'user-gps-dm',
    gpsHodId: 'user-gps-hod',
    gpsHodIds: ['user-gps-hod', 'user-gps-mgr'],
    stage3ApprovalPolicy: 'ALL_REQUIRED',
    stage5ApprovalPolicy: 'ANY_ONE'
  },
  {
    id: 'map-mach',
    departmentId: 'dept-mach',
    deptManagerId: 'user-mgr-mach',
    deptHodId: 'user-hod-mach',
    gpsTlGlId: 'user-gps-tlgl',
    gpsTlGlIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
    gpsDmId: 'user-gps-dm',
    gpsHodId: 'user-gps-hod',
    gpsHodIds: ['user-gps-hod', 'user-gps-mgr'],
    stage3ApprovalPolicy: 'ALL_REQUIRED',
    stage5ApprovalPolicy: 'ANY_ONE'
  },
  {
    id: 'map-gps',
    departmentId: 'dept-gps',
    deptManagerId: 'user-gps-dm',
    deptHodId: 'user-gps-hod',
    gpsTlGlId: 'user-gps-tlgl',
    gpsTlGlIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
    gpsDmId: 'user-gps-dm',
    gpsHodId: 'user-gps-hod',
    gpsHodIds: ['user-gps-hod', 'user-gps-mgr'],
    stage3ApprovalPolicy: 'ALL_REQUIRED',
    stage5ApprovalPolicy: 'ANY_ONE'
  }
];

/**
 * Sample mock parts clearly separated from production Part Master API.
 * Placeholder part numbers for local development and demonstration only.
 */
export const SEED_MOCK_PARTS: MockPartRecord[] = [
  {
    id: 'part-001',
    gpsPartNumber: 'MOCK-GPS-001',
    descriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
    category: 'Connectors',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-002',
    gpsPartNumber: 'MOCK-GPS-002',
    descriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
    category: 'Connectors',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-003',
    gpsPartNumber: 'MOCK-GPS-003',
    descriptionSpec: 'SAMPLE HINGE CONNECTOR STOPPER [MOCK]',
    category: 'Fasteners',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-004',
    gpsPartNumber: 'MOCK-GPS-004',
    descriptionSpec: 'SAMPLE LINEAR ROLLER GUIDE (SERIES-B) [MOCK]',
    category: 'Motion',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-005',
    gpsPartNumber: 'MOCK-GPS-005',
    descriptionSpec: 'SAMPLE CASTER DIA100 URETHANE W/ BRAKE [MOCK]',
    category: 'Hardware',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-006',
    gpsPartNumber: 'MOCK-GPS-006',
    descriptionSpec: 'SAMPLE INNER CAP SEAL TYPE-S [MOCK]',
    category: 'Seals',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-007',
    gpsPartNumber: 'MOCK-GPS-007',
    descriptionSpec: 'SAMPLE PROXIMITY SENSOR M12 PNP [MOCK]',
    category: 'Sensors',
    defaultUnit: 'Nos',
    isActive: true
  },
  {
    id: 'part-008',
    gpsPartNumber: 'MOCK-GPS-008',
    descriptionSpec: 'SAMPLE TORQUE SOCKET 14MM IMPACT [MOCK]',
    category: 'Tooling',
    defaultUnit: 'Nos',
    isActive: true
  }
];
