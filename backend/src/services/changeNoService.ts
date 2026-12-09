import { IDataRepository } from '../repositories/types';

/**
 * Generates Change No. following the exact printed rule in DMR1213.pdf:
 *   GPS+MMYY+Serial (Ex. GPS090615001)
 *
 * Works identically regardless of which department raises the request.
 * Uses a 4-digit zero-padded serial per MMYY period (e.g., GPS12260001).
 */
export function getPeriodMmYy(date: Date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yy = String(date.getFullYear()).slice(-2);
  return `${mm}${yy}`;
}

export function formatChangeNo(date: Date, serial: number): string {
  if (!Number.isInteger(serial) || serial < 1) {
    throw new Error(`Invalid Change No. serial: ${serial}`);
  }
  const mmYy = getPeriodMmYy(date);
  const serialPadded = String(serial).padStart(4, '0');
  return `GPS${mmYy}${serialPadded}`;
}

export class ChangeNoService {
  constructor(private readonly repo: IDataRepository) {}

  async generateNextChangeNo(date: Date = new Date()): Promise<string> {
    const period = getPeriodMmYy(date);
    const serial = await this.repo.nextChangeNoSerial(period);
    return formatChangeNo(date, serial);
  }

  async previewNextChangeNo(date: Date = new Date()): Promise<string> {
    const period = getPeriodMmYy(date);
    const serial = await this.repo.peekChangeNoSerial(period);
    return formatChangeNo(date, serial);
  }
}
