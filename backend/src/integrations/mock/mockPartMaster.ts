import { MockPartRecord } from '../../types/domain';
import { IGpsPartMasterService, PartMasterItem } from '../interfaces';

export interface IMockPartStore {
  listMockParts(search?: string): Promise<MockPartRecord[]>;
  getMockPartByNumber(gpsPartNumber: string): Promise<MockPartRecord | null>;
  upsertMockPart(part: Omit<MockPartRecord, 'id'>): Promise<MockPartRecord>;
}

/**
 * Development- and test-only Mock GPS Part Master Service.
 * Loaded lazily ONLY when NODE_ENV !== 'production' and PART_MASTER_ADAPTER='mock'.
 */
export class MockGpsPartMasterService implements IGpsPartMasterService {
  readonly adapterName = 'MockGpsPartMasterService (DEV ONLY)';

  constructor(private readonly store: IMockPartStore) {}

  async searchParts(query?: string): Promise<PartMasterItem[]> {
    const rows = await this.store.listMockParts(query);
    return rows.map((p) => ({
      gpsPartNumber: p.gpsPartNumber,
      descriptionSpec: p.descriptionSpec,
      category: p.category,
      defaultUnit: p.defaultUnit,
      source: 'mock'
    }));
  }

  async getPartByNumber(gpsPartNumber: string): Promise<PartMasterItem | null> {
    const p = await this.store.getMockPartByNumber(gpsPartNumber);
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
    return this.store.upsertMockPart(part);
  }
}
