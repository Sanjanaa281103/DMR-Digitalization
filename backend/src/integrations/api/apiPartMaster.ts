import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { IGpsPartMasterService, PartMasterItem } from '../interfaces';

export interface ApiPartMasterOptions {
  apiUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxPages?: number;
  fetchFn?: typeof fetch;
}

interface RawPartMasterResponse {
  data?: unknown;
  next?: unknown;
  nextPage?: unknown;
  next_page?: unknown;
  next_page_url?: unknown;
  page?: unknown;
  currentPage?: unknown;
  totalPages?: unknown;
  total_pages?: unknown;
  last_page?: unknown;
  hasMore?: unknown;
  has_more?: unknown;
  total?: unknown;
  totalCount?: unknown;
  total_records?: unknown;
  links?: { next?: unknown } | null;
}

function extractPrimitiveString(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

function readRowField(row: Record<string, unknown>, candidates: string[]): string {
  for (const key of candidates) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      return extractPrimitiveString(row[key]);
    }
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of candidates) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null) {
      return extractPrimitiveString(val);
    }
  }
  return '';
}

export function formatPartDescriptionSpec(description: string, specification: string): string {
  const desc = description.trim();
  const spec = specification.trim();
  return desc || spec || '';
}

function parseOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Production GPS Part Master adapter that queries the IT-provided REST endpoint
 * with backend-only Bearer token authentication.
 */
export class ApiGpsPartMasterService implements IGpsPartMasterService {
  readonly adapterName = 'ApiGpsPartMasterService (IT Part Master API)';
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly maxPages: number;
  private readonly fetchFn: typeof fetch;
  private cachedParts: { items: PartMasterItem[]; expiresAt: number } | null = null;
  private inFlightFetch: Promise<PartMasterItem[]> | null = null;

  constructor(options?: ApiPartMasterOptions) {
    this.apiUrl = (options?.apiUrl ?? env.PART_MASTER_API_URL ?? '').trim();
    this.apiKey = (options?.apiKey ?? env.PART_MASTER_API_KEY ?? '').trim();
    this.timeoutMs = options?.timeoutMs ?? env.PART_MASTER_API_TIMEOUT_MS;
    this.cacheTtlMs = options?.cacheTtlMs ?? env.PART_MASTER_CACHE_TTL_MS;
    this.maxPages = options?.maxPages ?? env.PART_MASTER_API_MAX_PAGES ?? 100;
    this.fetchFn = options?.fetchFn ?? fetch;

    if (!this.apiUrl) {
      throw new AppError(
        500,
        'GPS Part Master API configuration error: PART_MASTER_API_URL is required when PART_MASTER_ADAPTER="api".',
        'PART_MASTER_CONFIG_ERROR'
      );
    }
    try {
      const parsed = new URL(this.apiUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      throw new AppError(
        500,
        'GPS Part Master API configuration error: PART_MASTER_API_URL must be a valid HTTP/HTTPS URL.',
        'PART_MASTER_CONFIG_ERROR'
      );
    }
    if (!this.apiKey) {
      throw new AppError(
        500,
        'GPS Part Master API configuration error: PART_MASTER_API_KEY is required when PART_MASTER_ADAPTER="api".',
        'PART_MASTER_CONFIG_ERROR'
      );
    }
  }

  private mapRow(raw: unknown): PartMasterItem | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    const row = raw as Record<string, unknown>;
    const gpsPartNumber = readRowField(row, ['PARTNO', 'PART_NO', 'partNumber']);
    if (!gpsPartNumber) {
      return null;
    }
    const description = readRowField(row, ['PART_DESCRIPTION', 'DESCRIPTION']);
    const specification = readRowField(row, ['SPECIFICATION', 'SPEC']);
    const location = readRowField(row, ['LOCATION', 'LOC']);
    const descriptionSpec = formatPartDescriptionSpec(description, specification);

    return {
      gpsPartNumber,
      descriptionSpec,
      description: description || undefined,
      specification: specification || undefined,
      location: location || undefined,
      category: location || 'GPS',
      defaultUnit: '',
      source: 'company-api'
    };
  }

  private resolveNextPageUrl(params: {
    currentUrl: string;
    body: RawPartMasterResponse;
    pageIndex: number;
    rawRowCount: number;
    newItemsAdded: number;
    totalAccumulatedRawRows: number;
  }): string | null {
    const {
      currentUrl,
      body,
      pageIndex,
      rawRowCount,
      newItemsAdded,
      totalAccumulatedRawRows
    } = params;

    const explicitNextLink =
      (typeof body.next === 'string' && body.next.trim()) ||
      (typeof body.next_page_url === 'string' && body.next_page_url.trim()) ||
      (typeof body.links?.next === 'string' && body.links.next.trim()) ||
      '';
    if (explicitNextLink) {
      try {
        return new URL(explicitNextLink, currentUrl).toString();
      } catch {
        return null;
      }
    }

    const totalPages = parseOptionalNumber(body.totalPages ?? body.total_pages ?? body.last_page);
    if (totalPages !== null) {
      if (pageIndex >= totalPages) return null;
      const nextUrl = new URL(currentUrl);
      nextUrl.searchParams.set('page', String(pageIndex + 1));
      return nextUrl.toString();
    }

    const hasMore = body.hasMore ?? body.has_more;
    if (typeof hasMore === 'boolean') {
      if (!hasMore) return null;
      const explicitNextPage = parseOptionalNumber(body.nextPage ?? body.next_page);
      const nextUrl = new URL(currentUrl);
      nextUrl.searchParams.set('page', String(explicitNextPage ?? pageIndex + 1));
      return nextUrl.toString();
    }

    const totalRecords = parseOptionalNumber(body.total ?? body.totalCount ?? body.total_records);
    if (totalRecords !== null) {
      if (totalAccumulatedRawRows >= totalRecords || rawRowCount === 0) {
        return null;
      }
      const nextUrl = new URL(currentUrl);
      nextUrl.searchParams.set('page', String(pageIndex + 1));
      return nextUrl.toString();
    }

    // Fallback when API uses `?page=N` without pagination metadata:
    // stop on empty page or when all rows on the page were duplicates (API ignored `page=`).
    const parsedCurrent = new URL(currentUrl);
    if (parsedCurrent.searchParams.has('page') && rawRowCount > 0 && newItemsAdded > 0) {
      parsedCurrent.searchParams.set('page', String(pageIndex + 1));
      return parsedCurrent.toString();
    }

    return null;
  }

  private async fetchPage(url: string): Promise<RawPartMasterResponse> {
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      const errCause =
        err instanceof Error && 'cause' in err && err.cause && typeof err.cause === 'object'
          ? (err.cause as { code?: unknown; name?: unknown })
          : null;
      const safeParsedUrl = (() => {
        try {
          const parsed = new URL(url);
          return `${parsed.origin}${parsed.pathname}${parsed.searchParams.get('page') ? `?page=${parsed.searchParams.get('page')}` : ''}`;
        } catch {
          return 'invalid-url';
        }
      })();
      console.error('[GPS Part Master API Error]', {
        endpoint: safeParsedUrl,
        timeoutMs: this.timeoutMs,
        errorName: err instanceof Error ? err.name : 'UnknownError',
        causeCode: errCause?.code ? String(errCause.code) : undefined
      });
      throw new AppError(
        isTimeout ? 504 : 502,
        isTimeout
          ? 'GPS Part Master API request timed out. Please verify network connectivity or retry.'
          : 'Unable to reach the GPS Part Master API. Please check network/firewall connectivity.',
        isTimeout ? 'PART_MASTER_TIMEOUT' : 'PART_MASTER_UNAVAILABLE'
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        502,
        'GPS Part Master API authentication failed. Please verify PART_MASTER_API_KEY on the server.',
        'PART_MASTER_AUTH_ERROR'
      );
    }

    if (!response.ok) {
      throw new AppError(
        502,
        `GPS Part Master API returned HTTP ${response.status}.`,
        'PART_MASTER_UNAVAILABLE'
      );
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new AppError(
        502,
        'GPS Part Master API returned an invalid non-JSON response.',
        'PART_MASTER_INVALID_RESPONSE'
      );
    }

    if (Array.isArray(parsed)) {
      return { data: parsed };
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as RawPartMasterResponse).data)) {
      throw new AppError(
        502,
        'GPS Part Master API response did not contain the expected "data" array.',
        'PART_MASTER_INVALID_RESPONSE'
      );
    }

    return parsed as RawPartMasterResponse;
  }

  private async fetchAllParts(): Promise<PartMasterItem[]> {
    const now = Date.now();
    if (this.cacheTtlMs > 0 && this.cachedParts) {
      if (this.cachedParts.expiresAt > now) {
        return this.cachedParts.items;
      }
      // Stale-while-revalidate: serve cached parts immediately and refresh in the background
      if (!this.inFlightFetch) {
        void this.startPartsFetch().catch((err) => {
          console.error('[GPS Part Master API Background Refresh Failed]', {
            error: err instanceof Error ? err.message : String(err)
          });
        });
      }
      return this.cachedParts.items;
    }
    if (this.inFlightFetch) {
      return this.inFlightFetch;
    }
    return this.startPartsFetch();
  }

  private startPartsFetch(): Promise<PartMasterItem[]> {
    let promise: Promise<PartMasterItem[]>;
    promise = (async () => {
      const items: PartMasterItem[] = [];
      const seenPartNumbers = new Set<string>();
      const visitedUrls = new Set<string>();

      const initialUrl = new URL(this.apiUrl);
      const initialPageParam = parseOptionalNumber(initialUrl.searchParams.get('page'));
      let pageIndex = initialPageParam && initialPageParam > 0 ? initialPageParam : 1;
      let nextUrl: string | null = initialUrl.toString();
      let totalAccumulatedRawRows = 0;
      let previousPageSignature: string | null = null;

      while (nextUrl && !visitedUrls.has(nextUrl) && visitedUrls.size < this.maxPages) {
        visitedUrls.add(nextUrl);
        const body = await this.fetchPage(nextUrl);
        const rawRows = Array.isArray(body.data) ? body.data : [];
        const currentSignature = JSON.stringify(rawRows);
        if (pageIndex > 1 && rawRows.length > 0 && currentSignature === previousPageSignature) {
          break;
        }
        previousPageSignature = currentSignature;
        totalAccumulatedRawRows += rawRows.length;

        let newItemsAdded = 0;
        for (const raw of rawRows) {
          const mapped = this.mapRow(raw);
          if (!mapped) continue;
          const key = mapped.gpsPartNumber.toUpperCase();
          if (!seenPartNumbers.has(key)) {
            seenPartNumbers.add(key);
            items.push(mapped);
            newItemsAdded += 1;
          }
        }

        nextUrl = this.resolveNextPageUrl({
          currentUrl: nextUrl,
          body,
          pageIndex,
          rawRowCount: rawRows.length,
          newItemsAdded,
          totalAccumulatedRawRows
        });
        pageIndex += 1;
      }

      if (nextUrl && !visitedUrls.has(nextUrl) && visitedUrls.size >= this.maxPages) {
        const truncatedNextUrl = nextUrl;
        const safeNextUrl = (() => {
          try {
            const parsed = new URL(truncatedNextUrl);
            const page = parsed.searchParams.get('page');
            return `${parsed.origin}${parsed.pathname}${page ? `?page=${page}` : ''}`;
          } catch {
            return 'invalid-url';
          }
        })();
        console.error('[GPS Part Master API Pagination Truncated]', {
          maxPages: this.maxPages,
          pagesFetched: visitedUrls.size,
          partsLoaded: items.length,
          nextUrl: safeNextUrl
        });
      }

      if (this.cacheTtlMs > 0) {
        this.cachedParts = {
          items,
          expiresAt: Date.now() + this.cacheTtlMs
        };
      }
      return items;
    })().finally(() => {
      if (this.inFlightFetch === promise) {
        this.inFlightFetch = null;
      }
    });

    this.inFlightFetch = promise;
    return promise;
  }

  async searchParts(query?: string): Promise<PartMasterItem[]> {
    const all = await this.fetchAllParts();
    const q = query?.trim().toLowerCase();
    if (!q) {
      return all;
    }
    return all.filter(
      (p) =>
        p.gpsPartNumber.toLowerCase().includes(q) ||
        p.descriptionSpec.toLowerCase().includes(q) ||
        (p.specification?.toLowerCase().includes(q) ?? false) ||
        p.category.toLowerCase().includes(q) ||
        (p.location?.toLowerCase().includes(q) ?? false)
    );
  }

  async getPartByNumber(gpsPartNumber: string): Promise<PartMasterItem | null> {
    const target = gpsPartNumber.trim().toUpperCase();
    if (!target) {
      return null;
    }
    const all = await this.fetchAllParts();
    return all.find((p) => p.gpsPartNumber.toUpperCase() === target) ?? null;
  }
}
