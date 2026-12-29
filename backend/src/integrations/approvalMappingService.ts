import { IDataRepository } from '../repositories/types';
import { ApprovalMappingRecord, ApprovalPolicy } from '../types/domain';
import { IApprovalMappingService } from './interfaces';

/**
 * Repository-backed Approval Mapping Service.
 * Resolves Department Manager, Department HOD, and GPS TL/GL/DM/HOD assignments
 * stored in the application database.
 */
export class RepositoryApprovalMappingService implements IApprovalMappingService {
  readonly adapterName = 'RepositoryApprovalMappingService (Database)';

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
      gpsTlGlIds?: string[];
      gpsDmId: string;
      gpsHodId: string;
      gpsHodIds?: string[];
      stage3ApprovalPolicy?: ApprovalPolicy;
      stage5ApprovalPolicy?: ApprovalPolicy;
    }
  ): Promise<ApprovalMappingRecord> {
    return this.repo.upsertApprovalMapping(departmentId, mapping);
  }
}
