import { AppError } from './errors';

export interface ParsedDateRange {
  fromDate?: Date;
  toDate?: Date;
}

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDateBoundary(
  raw: unknown,
  boundary: 'start' | 'end',
  tzOffsetMinutes: number,
  fieldLabel: string
): Date | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') {
    throw new AppError(400, `Invalid ${fieldLabel}.`, 'VALIDATION_ERROR', {
      [boundary === 'start' ? 'fromDate' : 'toDate']: `Invalid ${fieldLabel}.`
    });
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const dateOnlyMatch = DATE_ONLY_PATTERN.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number.parseInt(dateOnlyMatch[1], 10);
    const month = Number.parseInt(dateOnlyMatch[2], 10);
    const day = Number.parseInt(dateOnlyMatch[3], 10);

    // Validate strict calendar date (rejects e.g. 2026-02-30)
    const utcCheck = new Date(Date.UTC(year, month - 1, day));
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() !== month - 1 ||
      utcCheck.getUTCDate() !== day
    ) {
      throw new AppError(400, `Invalid ${fieldLabel}: "${trimmed}".`, 'VALIDATION_ERROR', {
        [boundary === 'start' ? 'fromDate' : 'toDate']: `Invalid ${fieldLabel}.`
      });
    }

    const baseUtcMs =
      boundary === 'start'
        ? Date.UTC(year, month - 1, day, 0, 0, 0, 0)
        : Date.UTC(year, month - 1, day, 23, 59, 59, 999);

    return new Date(baseUtcMs + tzOffsetMinutes * 60_000);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, `Invalid ${fieldLabel}: "${trimmed}".`, 'VALIDATION_ERROR', {
      [boundary === 'start' ? 'fromDate' : 'toDate']: `Invalid ${fieldLabel}.`
    });
  }
  return parsed;
}

export function parseDateRangeQuery(query: {
  fromDate?: unknown;
  toDate?: unknown;
  tzOffset?: unknown;
}): ParsedDateRange {
  let tzOffsetMinutes = 0;
  if (query.tzOffset !== undefined && query.tzOffset !== null && query.tzOffset !== '') {
    const rawOffset = typeof query.tzOffset === 'string' ? query.tzOffset.trim() : String(query.tzOffset);
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < -840 || parsedOffset > 840) {
      throw new AppError(400, 'Invalid timezone offset.', 'VALIDATION_ERROR', {
        tzOffset: 'Invalid timezone offset.'
      });
    }
    tzOffsetMinutes = parsedOffset;
  }

  const fromDate = parseDateBoundary(query.fromDate, 'start', tzOffsetMinutes, 'From Date');
  const toDate = parseDateBoundary(query.toDate, 'end', tzOffsetMinutes, 'To Date');

  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    throw new AppError(
      400,
      'From Date cannot be after To Date.',
      'INVALID_DATE_RANGE',
      {
        dateRange: 'From Date cannot be after To Date.'
      }
    );
  }

  return { fromDate, toDate };
}
