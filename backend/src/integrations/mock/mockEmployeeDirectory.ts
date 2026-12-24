import { IDataRepository } from '../../repositories/types';
import { formatDesignationDisplay } from '../../services/stageEligibility';
import { DepartmentRecord, UserWithDepartment } from '../../types/domain';
import { DirectoryEmployeeOption, IEmployeeDirectoryService } from '../interfaces';

/**
 * Development-only Mock Employee & Department Directory Service.
 * Replace with company HR/Active Directory/Entra ID adapter in production.
 * NOTE: Directory records intentionally exclude passwords and authentication secrets.
 */
export class MockEmployeeDirectoryService implements IEmployeeDirectoryService {
  readonly adapterName = 'MockEmployeeDirectoryService (DEV ONLY)';

  constructor(private readonly repo: IDataRepository) {}

  async listDepartments(): Promise<DepartmentRecord[]> {
    return this.repo.listDepartments();
  }

  async getDepartmentById(id: string): Promise<DepartmentRecord | null> {
    return this.repo.getDepartmentById(id);
  }

  async listUsers(): Promise<UserWithDepartment[]> {
    return this.repo.listUsers();
  }

  async searchEmployees(query?: string): Promise<DirectoryEmployeeOption[]> {
    const users = await this.repo.listUsers();
    const q = query?.trim().toLowerCase() ?? '';
    return users
      .filter((u) => u.isActive && Boolean(u.email?.trim()))
      .map((u) => ({
        employeeCode: u.employeeCode,
        displayName: u.displayName,
        designation: u.roleTitle,
        designationDisplay: formatDesignationDisplay(u.roleTitle),
        departmentCode: u.department?.code ?? '',
        departmentName: u.department?.name ?? '',
        email: u.email
      }))
      .filter((emp) => {
        if (!q) return true;
        return (
          emp.employeeCode.toLowerCase().includes(q) ||
          emp.displayName.toLowerCase().includes(q) ||
          emp.designation.toLowerCase().includes(q) ||
          emp.departmentName.toLowerCase().includes(q) ||
          emp.departmentCode.toLowerCase().includes(q)
        );
      });
  }

  async getUserById(id: string): Promise<UserWithDepartment | null> {
    return this.repo.getUserById(id);
  }

  async getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null> {
    return this.repo.getUserByEmployeeCode(employeeCode);
  }
}
