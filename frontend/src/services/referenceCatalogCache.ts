import {
  DirectoryEmployeeOption,
  DropdownOption,
  ManagedDropdownFieldKey,
  PartCatalogItem
} from '../types';
import { apiFetch } from './apiClient';

const REFERENCE_CACHE_TTL_MS = 60_000;
let currentSessionCacheKey = '';

export function setSessionCacheKey(key: string | null): void {
  const next = key?.trim() ?? '';
  if (next !== currentSessionCacheKey) {
    currentSessionCacheKey = next;
    clearReferenceCatalogCache();
  }
}

interface CacheEntry<T> {
  token: string;
  data: T;
  expiresAt: number;
}

export interface GetCachedEmployeesOptions {
  forceRefresh?: boolean;
  stage?: number;
  role?: 'TL' | 'GL';
  requesterDeptId?: string;
  query?: string;
  includeAll?: boolean;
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

type DropdownOptionsMap = { DIVISION: DropdownOption[]; LINE: DropdownOption[] };
let dropdownCache: CacheEntry<{ options: DropdownOptionsMap }> | null = null;
let dropdownInFlight: Promise<{ options: DropdownOptionsMap }> | null = null;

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
  const token = currentSessionCacheKey;
  const stageKey = options?.stage !== undefined ? String(options.stage) : 'all';
  const roleKey = options?.role ?? 'any';
  const deptKey = options?.requesterDeptId?.trim() ?? '';
  const queryKey = options?.query?.trim() ?? '';
  const includeAllKey = options?.includeAll ? 'all' : 'std';
  const cacheKey = `${stageKey}|${roleKey}|${deptKey}|${queryKey.toLowerCase()}|${includeAllKey}`;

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
  if (options?.role) {
    params.set('role', options.role);
  }
  if (deptKey) {
    params.set('requesterDeptId', deptKey);
  }
  if (queryKey) {
    params.set('q', queryKey);
  }
  if (options?.includeAll) {
    params.set('includeAll', 'true');
  }
  const qs = params.toString();
  const path = qs ? `/employees?${qs}` : '/employees';

  const reqToken = token;
  const promise = apiFetch<{ adapter: string; employees: DirectoryEmployeeOption[] }>(path)
    .then((res) => {
      if (reqToken && currentSessionCacheKey === reqToken) {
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
  const token = currentSessionCacheKey;
  if (!options?.forceRefresh && isEntryValid(partsCache, token)) {
    return partsCache.data;
  }
  if (!options?.forceRefresh && partsInFlight) {
    return partsInFlight;
  }

  const reqToken = token;
  const promise = apiFetch<{ adapter: string; parts: PartCatalogItem[] }>('/parts')
    .then((res) => {
      if (reqToken && currentSessionCacheKey === reqToken) {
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

export async function getCachedDropdownOptions(options?: {
  forceRefresh?: boolean;
}): Promise<{ options: DropdownOptionsMap }> {
  const token = currentSessionCacheKey;
  if (!options?.forceRefresh && isEntryValid(dropdownCache, token)) {
    return dropdownCache.data;
  }
  if (!options?.forceRefresh && dropdownInFlight) {
    return dropdownInFlight;
  }

  const reqToken = token;
  const promise = apiFetch<{ options: DropdownOptionsMap }>('/dropdown-options')
    .then((res) => {
      if (reqToken && currentSessionCacheKey === reqToken) {
        dropdownCache = {
          token: reqToken,
          data: res,
          expiresAt: Date.now() + REFERENCE_CACHE_TTL_MS
        };
      }
      return res;
    })
    .finally(() => {
      if (dropdownInFlight === promise) {
        dropdownInFlight = null;
      }
    });

  dropdownInFlight = promise;
  return promise;
}

export async function createManagedDropdownOption(
  fieldKey: ManagedDropdownFieldKey,
  value: string
): Promise<DropdownOption> {
  const res = await apiFetch<{ option: DropdownOption }>('/dropdown-options', {
    method: 'POST',
    body: JSON.stringify({ fieldKey, value })
  });
  dropdownCache = null;
  return res.option;
}

export async function deleteManagedDropdownOption(id: string): Promise<DropdownOption> {
  const res = await apiFetch<{ option: DropdownOption }>(
    `/dropdown-options/${encodeURIComponent(id)}`,
    {
      method: 'DELETE'
    }
  );
  dropdownCache = null;
  return res.option;
}

export function clearReferenceCatalogCache(): void {
  employeesCache.clear();
  employeesInFlight.clear();
  partsCache = null;
  partsInFlight = null;
  dropdownCache = null;
  dropdownInFlight = null;
}
