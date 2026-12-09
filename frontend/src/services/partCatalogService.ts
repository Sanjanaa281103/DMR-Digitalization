import { PartCatalogItem } from '../types';
import { apiFetch } from './apiClient';

/**
 * Separated Part Catalog Service for the Frontend.
 *
 * Currently routes through the backend's MockGpsPartMasterService (`/api/parts`).
 * When company IT delivers the production GPS Part Master API, only the backend
 * adapter (or this service's target endpoint) changes — the ChangePointTable UI
 * requires zero rewrites.
 */
export interface IPartCatalogClient {
  searchParts(query?: string): Promise<{ adapter: string; parts: PartCatalogItem[] }>;
  getPartByNumber(partNumber: string): Promise<PartCatalogItem | null>;
}

export const partCatalogService: IPartCatalogClient = {
  async searchParts(query?: string) {
    const qs = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
    return apiFetch<{ adapter: string; parts: PartCatalogItem[] }>(`/parts${qs}`);
  },

  async getPartByNumber(partNumber: string) {
    try {
      const res = await apiFetch<{ part: PartCatalogItem }>(
        `/parts/${encodeURIComponent(partNumber)}`
      );
      return res.part;
    } catch {
      return null;
    }
  }
};
