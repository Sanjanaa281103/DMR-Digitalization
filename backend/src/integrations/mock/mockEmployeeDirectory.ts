import { IDataRepository } from '../../repositories/types';
import { DepartmentRecord, UserWithDepartment } from '../../types/domain';
import { IEmployeeDirectoryService } from '../interfaces';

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

  async getUserById(id: string): Promise<UserWithDepartment | null> {
    return this.repo.getUserById(id);
  }

  async getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null> {
    return this.repo.getUserByEmployeeCode(employeeCode);
  }
}
