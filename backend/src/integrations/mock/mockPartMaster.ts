import { IDataRepository } from '../../repositories/types';
import { MockPartRecord } from '../../types/domain';
import { IGpsPartMasterService, PartMasterItem } from '../interfaces';

/**
 * Development-only Mock GPS Part Master Service.
 * Clearly separated so it can be swapped with the real Company GPS Part Master API
 * once IT confirms endpoints, authentication, and payload schemas.
 */
export class MockGpsPartMasterService implements IGpsPartMasterService {
  readonly adapterName = 'MockGpsPartMasterService (DEV ONLY)';

  constructor(private readonly repo: IDataRepository) {}

  async searchParts(query?: string): Promise<PartMasterItem[]> {
    const rows = await this.repo.listMockParts(query);
    return rows.map((p) => ({
      gpsPartNumber: p.gpsPartNumber,
      descriptionSpec: p.descriptionSpec,
      category: p.category,
      defaultUnit: p.defaultUnit,
      source: 'mock'
    }));
  }

  async getPartByNumber(gpsPartNumber: string): Promise<PartMasterItem | null> {
    const p = await this.repo.getMockPartByNumber(gpsPartNumber);
    if (!p) return null;
    return {
      gpsPartNumber: p.gpsPartNumber,
      descriptionSpec: p.descriptionSpec,
      category: p.category,
      defaultUnit: p.defaultUnit,
      source: 'mock'
    };
  }

  async upsertMockPart(part: Omit<MockPartRecord, 'id'>): Promise<MockPartRecord> {
    return this.repo.upsertMockPart(part);
  }
}
