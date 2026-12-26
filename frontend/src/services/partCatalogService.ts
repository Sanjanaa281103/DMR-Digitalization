import { PartCatalogItem } from '../types';
import { apiFetch } from './apiClient';
import { getCachedParts } from './referenceCatalogCache';

/**
 * Separated Part Catalog Service for the Frontend.
 *
 * Uses backend `/api/parts` (backed by Mock or Company Part Master API),
 * sharing in-flight requests and short session-bound cache entries when browsing.
 */
export interface IPartCatalogClient {
  searchParts(
    query?: string,
    options?: { forceRefresh?: boolean }
  ): Promise<{ adapter: string; parts: PartCatalogItem[] }>;
  getPartByNumber(partNumber: string): Promise<PartCatalogItem | null>;
}

export const partCatalogService: IPartCatalogClient = {
  async searchParts(query?: string, options?: { forceRefresh?: boolean }) {
    if (!query?.trim()) {
      return getCachedParts(options);
    }
    const qs = `?q=${encodeURIComponent(query.trim())}`;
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
