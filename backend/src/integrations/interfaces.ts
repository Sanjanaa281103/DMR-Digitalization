import {
  ApprovalMappingRecord,
  ApprovalPolicy,
  DepartmentRecord,
  MockPartRecord,
  NotificationLogRecord,
  UserWithDepartment
} from '../types/domain';

export interface PartMasterItem {
  gpsPartNumber: string;
  descriptionSpec: string;
  description?: string;
  specification?: string;
  location?: string;
  category: string;
  defaultUnit: string;
  source: 'mock' | 'company-api';
}

export interface IGpsPartMasterService {
  readonly adapterName: string;
  searchParts(query?: string): Promise<PartMasterItem[]>;
  getPartByNumber(gpsPartNumber: string): Promise<PartMasterItem | null>;
  upsertMockPart?(part: Omit<MockPartRecord, 'id'>): Promise<MockPartRecord>;
}

export interface DirectoryEmployeeOption {
  employeeCode: string;
  displayName: string;
  designation: string;
  designationDisplay?: string;
  empGrade?: string;
  departmentCode: string;
  departmentName: string;
  email: string;
  reportingManagerEmpNo?: string;
  hodEmpNo?: string;
}

/**
 * Employee & Department Directory Interface.
 * NOTE: A directory API returning employee IDs and emails must NEVER be treated
 * as password authentication. Authentication is handled strictly by IAuthService.
 */
export interface IEmployeeDirectoryService {
  readonly adapterName: string;
  listDepartments(): Promise<DepartmentRecord[]>;
  getDepartmentById(id: string): Promise<DepartmentRecord | null>;
  listUsers(): Promise<UserWithDepartment[]>;
  searchEmployees(query?: string): Promise<DirectoryEmployeeOption[]>;
  getUserById(id: string): Promise<UserWithDepartment | null>;
  getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null>;
}

export interface IApprovalMappingService {
  readonly adapterName: string;
  listMappings(): Promise<ApprovalMappingRecord[]>;
  getMappingForDepartment(departmentId: string): Promise<ApprovalMappingRecord | null>;
  updateMapping(
    departmentId: string,
    mapping: {
      deptManagerId: string;
      deptHodId: string;
      gpsTlGlId: string;
      gpsTlGlIds?: string[];
      gpsDmId: string;
      gpsHodId: string;
      gpsHodIds?: string[];
      stage3ApprovalPolicy?: ApprovalPolicy;
      stage5ApprovalPolicy?: ApprovalPolicy;
    }
  ): Promise<ApprovalMappingRecord>;
}

export interface AuthSessionContext {
  user: UserWithDepartment;
  authMode: 'mock-dev' | 'sso-oidc';
}

export type LoginResult =
  | {
      status: 'AUTHENTICATED';
      token: string;
      authMode: 'mock-dev' | 'sso-oidc';
      user: UserWithDepartment;
    }
  | {
      status: 'ACTIVATION_REQUIRED';
      activationToken: string;
      employeeCode: string;
      displayName: string;
      message: string;
    };

export interface IAuthService {
  readonly adapterName: string;
  readonly mode: 'mock-dev' | 'sso-oidc';
  validateSession(sessionToken: string): Promise<AuthSessionContext | null>;
  loginWithCredentials(employeeId: string, password: string): Promise<LoginResult>;
  activateAccount(input: {
    activationToken?: string;
    employeeId?: string;
    temporaryPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<Extract<LoginResult, { status: 'AUTHENTICATED' }>>;
  requestPasswordReset(employeeId: string): Promise<{ message: string }>;
  resetPassword(input: {
    employeeId: string;
    verificationCode: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ message: string }>;
  logout(sessionToken: string): Promise<void>;
}

export interface DispatchNotificationPayload {
  requestId: string | null;
  changeNo: string;
  stageNumber: number;
  eventType: NotificationLogRecord['eventType'];
  recipientEmail: string;
  recipientName: string;
  subject: string;
  messageBody: string;
}

export interface INotificationService {
  readonly adapterName: string;
  send(payload: DispatchNotificationPayload): Promise<NotificationLogRecord>;
  listLogs(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
  }): Promise<NotificationLogRecord[]>;
}
