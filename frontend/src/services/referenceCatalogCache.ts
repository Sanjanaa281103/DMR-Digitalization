import { DirectoryEmployeeOption, PartCatalogItem } from '../types';
import { apiFetch, getStoredSessionToken } from './apiClient';

const REFERENCE_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  token: string;
  data: T;
  expiresAt: number;
}

export interface GetCachedEmployeesOptions {
  forceRefresh?: boolean;
  stage?: number;
  requesterDeptId?: string;
}

const employeesCache = new Map<
  string,
  CacheEntry<{ adapter: string; employees: DirectoryEmployeeOption[] }>
>();
const employeesInFlight = new Map<
  string,
  Promise<{ adapter: string; employees: DirectoryEmployeeOption[] }>
>();

let partsCache: CacheEntry<{ adapter: string; parts: PartCatalogItem[] }> | null = null;
let partsInFlight: Promise<{ adapter: string; parts: PartCatalogItem[] }> | null = null;

function isEntryValid<T>(entry: CacheEntry<T> | null | undefined, currentToken: string): entry is CacheEntry<T> {
  return Boolean(
    entry &&
      currentToken &&
      entry.token === currentToken &&
      entry.expiresAt > Date.now()
  );
}

/**
 * Fetches `/employees` (optionally scoped by approval `stage` and `requesterDeptId`)
 * with concurrent in-flight deduplication and a short session-bound TTL so navigating
 * between Create Request and Request Details stays fast.
 */
export async function getCachedEmployees(
  options?: GetCachedEmployeesOptions
): Promise<{ adapter: string; employees: DirectoryEmployeeOption[] }> {
  const token = getStoredSessionToken() ?? '';
  const stageKey = options?.stage !== undefined ? String(options.stage) : 'all';
  const deptKey = options?.requesterDeptId?.trim() ?? '';
  const cacheKey = `${stageKey}|${deptKey}`;

  const cached = employeesCache.get(cacheKey);
  if (!options?.forceRefresh && isEntryValid(cached, token)) {
    return cached.data;
  }
  const existingFlight = employeesInFlight.get(cacheKey);
  if (!options?.forceRefresh && existingFlight) {
    return existingFlight;
  }

  const params = new URLSearchParams();
  if (options?.stage !== undefined) {
    params.set('stage', String(options.stage));
  }
  if (deptKey) {
    params.set('requesterDeptId', deptKey);
  }
  const qs = params.toString();
  const path = qs ? `/employees?${qs}` : '/employees';

  const reqToken = token;
  const promise = apiFetch<{ adapter: string; employees: DirectoryEmployeeOption[] }>(path)
    .then((res) => {
      if (reqToken && getStoredSessionToken() === reqToken) {
        employeesCache.set(cacheKey, {
          token: reqToken,
          data: res,
          expiresAt: Date.now() + REFERENCE_CACHE_TTL_MS
        });
      }
      return res;
    })
    .finally(() => {
      if (employeesInFlight.get(cacheKey) === promise) {
        employeesInFlight.delete(cacheKey);
      }
    });

  employeesInFlight.set(cacheKey, promise);
  return promise;
}

/**
 * Fetches `/parts` with concurrent in-flight deduplication and a short
 * session-bound TTL. Explicit Retry passes `forceRefresh: true` to bypass cache.
 */
export async function getCachedParts(options?: {
  forceRefresh?: boolean;
}): Promise<{ adapter: string; parts: PartCatalogItem[] }> {
  const token = getStoredSessionToken() ?? '';
  if (!options?.forceRefresh && isEntryValid(partsCache, token)) {
    return partsCache.data;
  }
  if (!options?.forceRefresh && partsInFlight) {
    return partsInFlight;
  }

  const reqToken = token;
  const promise = apiFetch<{ adapter: string; parts: PartCatalogItem[] }>('/parts')
    .then((res) => {
      if (reqToken && getStoredSessionToken() === reqToken) {
        partsCache = {
          token: reqToken,
          data: res,
          expiresAt: Date.now() + REFERENCE_CACHE_TTL_MS
        };
      }
      return res;
    })
    .finally(() => {
      if (partsInFlight === promise) {
        partsInFlight = null;
      }
    });

  partsInFlight = promise;
  return promise;
}

export function clearReferenceCatalogCache(): void {
  employeesCache.clear();
  employeesInFlight.clear();
  partsCache = null;
  partsInFlight = null;
}
