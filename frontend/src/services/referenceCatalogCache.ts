import { DirectoryEmployeeOption, PartCatalogItem } from '../types';
import { apiFetch, getStoredSessionToken } from './apiClient';

const REFERENCE_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  token: string;
  data: T;
  expiresAt: number;
}

let employeesCache: CacheEntry<{ adapter: string; employees: DirectoryEmployeeOption[] }> | null =
  null;
let employeesInFlight: Promise<{ adapter: string; employees: DirectoryEmployeeOption[] }> | null =
  null;

let partsCache: CacheEntry<{ adapter: string; parts: PartCatalogItem[] }> | null = null;
let partsInFlight: Promise<{ adapter: string; parts: PartCatalogItem[] }> | null = null;

function isEntryValid<T>(entry: CacheEntry<T> | null, currentToken: string): entry is CacheEntry<T> {
  return Boolean(
    entry &&
      currentToken &&
      entry.token === currentToken &&
      entry.expiresAt > Date.now()
  );
}

/**
 * Fetches `/employees` with concurrent in-flight deduplication and a short
 * session-bound TTL so navigating between Create Request and Request Details
 * does not repeatedly download the entire directory over the LAN.
 */
export async function getCachedEmployees(options?: {
  forceRefresh?: boolean;
}): Promise<{ adapter: string; employees: DirectoryEmployeeOption[] }> {
  const token = getStoredSessionToken() ?? '';
  if (!options?.forceRefresh && isEntryValid(employeesCache, token)) {
    return employeesCache.data;
  }
  if (!options?.forceRefresh && employeesInFlight) {
    return employeesInFlight;
  }

  const reqToken = token;
  const promise = apiFetch<{ adapter: string; employees: DirectoryEmployeeOption[] }>('/employees')
    .then((res) => {
      if (reqToken && getStoredSessionToken() === reqToken) {
        employeesCache = {
          token: reqToken,
          data: res,
          expiresAt: Date.now() + REFERENCE_CACHE_TTL_MS
        };
      }
      return res;
    })
    .finally(() => {
      if (employeesInFlight === promise) {
        employeesInFlight = null;
      }
    });

  employeesInFlight = promise;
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
  employeesCache = null;
  employeesInFlight = null;
  partsCache = null;
  partsInFlight = null;
}
