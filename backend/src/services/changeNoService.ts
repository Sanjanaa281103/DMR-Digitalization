import { IDataRepository } from '../repositories/types';

export const CHANGE_NO_TIME_ZONE = 'Asia/Kolkata';

const IST_PERIOD_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHANGE_NO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit'
});

function getIstPeriodParts(date: Date): { month: string; year: string } {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error('Invalid date provided for Change No. period calculation.');
  }
  const parts = IST_PERIOD_FORMATTER.formatToParts(date);
  const month = parts.find((p) => p.type === 'month')?.value;
  const year = parts.find((p) => p.type === 'year')?.value;
  if (!month || !year) {
    throw new Error('Unable to extract IST month/year for Change No. generation.');
  }
  return { month, year };
}

/**
 * Generates Change No. following the annual-serial format:
 *   GPS + MM + YYYY + SERIAL (e.g., GPS0120260001, GPS0220260114, GPS0120270001)
 *
 * Month and year are always evaluated in Asia/Kolkata (IST) regardless of host OS timezone.
 * Serial continues across all months of the same calendar year (YYYY) and
 * resets to 0001 when a new calendar year begins.
 */
export function getPeriodYear(date: Date = new Date()): string {
  return getIstPeriodParts(date).year;
}

export function getPeriodMmYyyy(date: Date = new Date()): string {
  const { month, year } = getIstPeriodParts(date);
  return `${month}${year}`;
}

export function getPeriodMmYy(date: Date = new Date()): string {
  const { month, year } = getIstPeriodParts(date);
  return `${month}${year.slice(-2)}`;
}

export function formatChangeNoFromPeriod(mmYyyy: string, serial: number): string {
  if (!Number.isInteger(serial) || serial < 1) {
    throw new Error(`Invalid Change No. serial: ${serial}`);
  }
  const serialPadded = String(serial).padStart(4, '0');
  return `GPS${mmYyyy}${serialPadded}`;
}

export function formatChangeNo(date: Date, serial: number): string {
  return formatChangeNoFromPeriod(getPeriodMmYyyy(date), serial);
}

export class ChangeNoService {
  private serialQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly repo: IDataRepository) {}

  buildAllocationPeriod(date: Date = new Date()): { yearKey: string; mmYyyy: string } {
    const { month, year } = getIstPeriodParts(date);
    return {
      yearKey: year,
      mmYyyy: `${month}${year}`
    };
  }

  runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const next = this.serialQueue.then(task, task);
    this.serialQueue = next.catch(() => undefined);
    return next;
  }

  async generateNextChangeNo(date: Date = new Date()): Promise<string> {
    return this.runSerialized(async () => {
      const { yearKey, mmYyyy } = this.buildAllocationPeriod(date);
      const serial = await this.repo.nextChangeNoSerial(yearKey);
      return formatChangeNoFromPeriod(mmYyyy, serial);
    });
  }

  async previewNextChangeNo(date: Date = new Date()): Promise<string> {
    const { yearKey, mmYyyy } = this.buildAllocationPeriod(date);
    const serial = await this.repo.peekChangeNoSerial(yearKey);
    return formatChangeNoFromPeriod(mmYyyy, serial);
  }
}
