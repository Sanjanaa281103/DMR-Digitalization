import { IDataRepository } from '../../repositories/types';
import { ApprovalMappingRecord } from '../../types/domain';
import { IApprovalMappingService } from '../interfaces';

/**
 * Development-only Configurable Approval Mapping Service.
 * Resolves Department Manager, Department HOD, and GPS TL/GL per department.
 */
export class MockApprovalMappingService implements IApprovalMappingService {
  readonly adapterName = 'MockApprovalMappingService (DEV ONLY)';

  constructor(private readonly repo: IDataRepository) {}

  async listMappings(): Promise<ApprovalMappingRecord[]> {
    return this.repo.listApprovalMappings();
  }

  async getMappingForDepartment(departmentId: string): Promise<ApprovalMappingRecord | null> {
    return this.repo.getApprovalMappingByDepartmentId(departmentId);
  }

  async updateMapping(
    departmentId: string,
    mapping: {
      deptManagerId: string;
      deptHodId: string;
      gpsTlGlId: string;
      gpsDmId: string;
      gpsHodId: string;
    }
  ): Promise<ApprovalMappingRecord> {
    return this.repo.upsertApprovalMapping(departmentId, mapping);
  }
}
