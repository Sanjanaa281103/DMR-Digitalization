import { describe, expect, it, vi } from 'vitest';
import {
  previewUnactivatedTempPasswords,
  updateUnactivatedTempPasswords
} from '../prisma/updateUnactivatedTempPassword';
import { hashPassword, verifyPassword } from '../src/utils/passwordHash';

function createMockCredentialPrisma(initialRows: Array<{
  id: string;
  userId: string;
  employeeCode: string;
  isActivated: boolean;
  passwordHash: string;
}>) {
  const rows = initialRows.map((r) => ({ ...r, updatedAt: new Date('2026-12-01T00:00:00Z') }));

  const authCredentialApi = {
    findMany: vi.fn(async ({ where, select }: any = {}) => {
      let filtered = rows.slice();
      if (where?.isActivated !== undefined) {
        filtered = filtered.filter((r) => r.isActivated === where.isActivated);
      }
      if (where?.id?.in) {
        const idSet = new Set(where.id.in);
        filtered = filtered.filter((r) => idSet.has(r.id));
      }
      filtered.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
      if (!select) return filtered.map((r) => ({ ...r }));
      return filtered.map((r) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(select)) {
          if (v) out[k] = (r as Record<string, unknown>)[k];
        }
        return out;
      });
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const r of rows) {
        if (
          (where.id === undefined || r.id === where.id) &&
          (where.isActivated === undefined || r.isActivated === where.isActivated)
        ) {
          r.passwordHash = data.passwordHash;
          r.updatedAt = new Date();
          count += 1;
        }
      }
      return { count };
    })
  };

  const prisma: any = {
    authCredential: authCredentialApi,
    $transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) =>
      fn({ authCredential: authCredentialApi })
    ),
    _rows: rows
  };

  return prisma;
}

describe('updateUnactivatedTempPassword Prisma script', () => {
  it('previews only unactivated accounts matching old temp password without modifying rows', async () => {
    const oldHash1 = await hashPassword('OldTempPass#1');
    const oldHash2 = await hashPassword('OldTempPass#1');
    const otherUnactivatedHash = await hashPassword('DifferentPass99');
    const activatedOldHash = await hashPassword('OldTempPass#1');

    const prisma = createMockCredentialPrisma([
      {
        id: 'cred-1',
        userId: 'user-1',
        employeeCode: 'EMP2002',
        isActivated: false,
        passwordHash: oldHash1
      },
      {
        id: 'cred-2',
        userId: 'user-2',
        employeeCode: 'EMP9001',
        isActivated: false,
        passwordHash: oldHash2
      },
      {
        id: 'cred-3',
        userId: 'user-3',
        employeeCode: 'EMP3004',
        isActivated: false,
        passwordHash: otherUnactivatedHash
      },
      {
        id: 'cred-4',
        userId: 'user-4',
        employeeCode: 'EMP1001',
        isActivated: true,
        passwordHash: activatedOldHash
      }
    ]);

    const preview = await previewUnactivatedTempPasswords(prisma, 'OldTempPass#1');
    expect(preview.matchingEmployeeCodes).toEqual(['EMP2002', 'EMP9001']);
    expect(preview.totalMatching).toBe(2);
    expect(preview.totalUnactivatedChecked).toBe(3);
    expect(preview.skippedUnactivatedCount).toBe(1);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma._rows[0].passwordHash).toBe(oldHash1);
  });

  it('updates matching unactivated rows with individually salted scrypt hashes in a transaction and verifies old/new passwords', async () => {
    const oldHash1 = await hashPassword('OldTempPass#1');
    const oldHash2 = await hashPassword('OldTempPass#1');
    const otherUnactivatedHash = await hashPassword('DifferentPass99');
    const activatedPersonalHash = await hashPassword('PersonalPass2026');

    const prisma = createMockCredentialPrisma([
      {
        id: 'cred-1',
        userId: 'user-1',
        employeeCode: 'EMP2002',
        isActivated: false,
        passwordHash: oldHash1
      },
      {
        id: 'cred-2',
        userId: 'user-2',
        employeeCode: 'EMP9001',
        isActivated: false,
        passwordHash: oldHash2
      },
      {
        id: 'cred-3',
        userId: 'user-3',
        employeeCode: 'EMP3004',
        isActivated: false,
        passwordHash: otherUnactivatedHash
      },
      {
        id: 'cred-4',
        userId: 'user-4',
        employeeCode: 'EMP1001',
        isActivated: true,
        passwordHash: activatedPersonalHash
      }
    ]);

    const result = await updateUnactivatedTempPasswords(prisma, {
      oldPassword: 'OldTempPass#1',
      newPassword: 'NewTempPass#2',
      apply: true
    });

    expect(result.applied).toBe(true);
    expect(result.affectedRows).toBe(2);
    expect(result.matchingEmployeeCodes).toEqual(['EMP2002', 'EMP9001']);
    expect(result.verifiedAccounts).toEqual([
      {
        employeeCode: 'EMP2002',
        isActivated: false,
        newPasswordValid: true,
        oldPasswordRejected: true
      },
      {
        employeeCode: 'EMP9001',
        isActivated: false,
        newPasswordValid: true,
        oldPasswordRejected: true
      }
    ]);

    // Individually salted scrypt hashes
    expect(prisma._rows[0].passwordHash.startsWith('scrypt$')).toBe(true);
    expect(prisma._rows[1].passwordHash.startsWith('scrypt$')).toBe(true);
    expect(prisma._rows[0].passwordHash).not.toBe(prisma._rows[1].passwordHash);

    // Non-matching and activated accounts remain completely unchanged
    expect(prisma._rows[2].passwordHash).toBe(otherUnactivatedHash);
    expect(prisma._rows[3].passwordHash).toBe(activatedPersonalHash);
    expect(prisma._rows[0].employeeCode).toBe('EMP2002');
    expect(prisma._rows[0].userId).toBe('user-1');
    expect(prisma._rows[0].isActivated).toBe(false);
    expect(await verifyPassword('NewTempPass#2', prisma._rows[0].passwordHash)).toBe(true);
    expect(await verifyPassword('OldTempPass#1', prisma._rows[0].passwordHash)).toBe(false);
  });
});
