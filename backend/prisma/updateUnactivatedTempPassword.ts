import { PrismaClient } from '@prisma/client';
import '../src/config/env';
import { hashPassword, verifyPassword } from '../src/utils/passwordHash';

export interface TempPasswordPreviewResult {
  matchingEmployeeCodes: string[];
  totalMatching: number;
  totalUnactivatedChecked: number;
  skippedUnactivatedCount: number;
}

export interface TempPasswordVerificationRow {
  employeeCode: string;
  isActivated: boolean;
  newPasswordValid: boolean;
  oldPasswordRejected: boolean;
}

export interface TempPasswordUpdateResult extends TempPasswordPreviewResult {
  applied: boolean;
  affectedRows: number;
  verifiedAccounts: TempPasswordVerificationRow[];
}

interface CandidateCredentialRow {
  id: string;
  userId: string;
  employeeCode: string;
  isActivated: boolean;
  passwordHash: string;
}

async function findMatchingUnactivatedCredentials(
  prisma: PrismaClient,
  oldPassword: string
): Promise<{
  matches: CandidateCredentialRow[];
  totalUnactivatedChecked: number;
}> {
  const unactivated = await prisma.authCredential.findMany({
    where: { isActivated: false },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      userId: true,
      employeeCode: true,
      isActivated: true,
      passwordHash: true
    }
  });

  const matches: CandidateCredentialRow[] = [];
  for (const row of unactivated) {
    if (row.isActivated) continue;
    const isMatch = await verifyPassword(oldPassword, row.passwordHash);
    if (isMatch) {
      matches.push(row);
    }
  }

  return {
    matches,
    totalUnactivatedChecked: unactivated.length
  };
}

/**
 * Read-only preview: finds AuthCredential records where isActivated = false
 * and passwordHash verifies against `oldPassword`. Never mutates data or logs secrets.
 */
export async function previewUnactivatedTempPasswords(
  prisma: PrismaClient,
  oldPassword: string
): Promise<TempPasswordPreviewResult> {
  const { matches, totalUnactivatedChecked } = await findMatchingUnactivatedCredentials(
    prisma,
    oldPassword
  );

  return {
    matchingEmployeeCodes: matches.map((m) => m.employeeCode),
    totalMatching: matches.length,
    totalUnactivatedChecked,
    skippedUnactivatedCount: totalUnactivatedChecked - matches.length
  };
}

/**
 * Updates AuthCredential records where isActivated = false and passwordHash verifies
 * against `oldPassword` to an individually salted scrypt hash of `newPassword`.
 * Runs in a single database transaction and verifies every updated row afterwards.
 * Defaults to preview-only unless `options.apply === true`.
 */
export async function updateUnactivatedTempPasswords(
  prisma: PrismaClient,
  options: {
    oldPassword: string;
    newPassword: string;
    apply?: boolean;
  }
): Promise<TempPasswordUpdateResult> {
  const apply = Boolean(options.apply);
  const { matches, totalUnactivatedChecked } = await findMatchingUnactivatedCredentials(
    prisma,
    options.oldPassword
  );

  const preview: TempPasswordPreviewResult = {
    matchingEmployeeCodes: matches.map((m) => m.employeeCode),
    totalMatching: matches.length,
    totalUnactivatedChecked,
    skippedUnactivatedCount: totalUnactivatedChecked - matches.length
  };

  if (!apply || matches.length === 0) {
    return {
      ...preview,
      applied: false,
      affectedRows: 0,
      verifiedAccounts: []
    };
  }

  // Generate an individually salted scrypt hash per matching account using existing hashPassword()
  const preparedUpdates: Array<{ id: string; employeeCode: string; nextHash: string }> = [];
  for (const row of matches) {
    const nextHash = await hashPassword(options.newPassword);
    preparedUpdates.push({
      id: row.id,
      employeeCode: row.employeeCode,
      nextHash
    });
  }

  const affectedRows = await prisma.$transaction(async (tx) => {
    let totalUpdated = 0;
    for (const item of preparedUpdates) {
      const res = await tx.authCredential.updateMany({
        where: {
          id: item.id,
          isActivated: false
        },
        data: {
          passwordHash: item.nextHash
        }
      });
      totalUpdated += res.count;
    }
    return totalUpdated;
  });

  // Post-update verification using existing verifyPassword()
  const updatedRows = await prisma.authCredential.findMany({
    where: {
      id: { in: preparedUpdates.map((u) => u.id) }
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      employeeCode: true,
      isActivated: true,
      passwordHash: true
    }
  });

  const verifiedAccounts: TempPasswordVerificationRow[] = [];
  for (const row of updatedRows) {
    const newPasswordValid = await verifyPassword(options.newPassword, row.passwordHash);
    const oldPasswordRejected = !(await verifyPassword(options.oldPassword, row.passwordHash));
    verifiedAccounts.push({
      employeeCode: row.employeeCode,
      isActivated: row.isActivated,
      newPasswordValid,
      oldPasswordRejected
    });
  }

  return {
    ...preview,
    applied: true,
    affectedRows,
    verifiedAccounts
  };
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[TEMP PASSWORD SCRIPT ERROR] Refusing to run legacy temp-password bulk helper when NODE_ENV=production.'
    );
  }
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');

  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error(
      'DATABASE_URL is not configured. Set DATABASE_URL in .env (or backend/.env) before connecting to PostgreSQL.'
    );
  }

  const oldPassword = process.env.OLD_TEMP_PASSWORD?.trim();
  const newPassword = process.env.NEW_TEMP_PASSWORD?.trim();
  if (!oldPassword) {
    throw new Error(
      'OLD_TEMP_PASSWORD environment variable is required when running updateUnactivatedTempPassword.'
    );
  }
  if (apply && !newPassword) {
    throw new Error(
      'NEW_TEMP_PASSWORD environment variable is required when running with --apply.'
    );
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$connect();
    if (!apply) {
      const preview = await previewUnactivatedTempPasswords(prisma, oldPassword);
      console.info(
        '[TEMP PASSWORD PREVIEW]',
        JSON.stringify(
          {
            mode: 'READ_ONLY_PREVIEW',
            ...preview
          },
          null,
          2
        )
      );
      return;
    }

    const result = await updateUnactivatedTempPasswords(prisma, {
      oldPassword,
      newPassword: newPassword!,
      apply: true
    });
    console.info(
      '[TEMP PASSWORD UPDATE]',
      JSON.stringify(
        {
          mode: 'APPLIED',
          ...result
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[TEMP PASSWORD SCRIPT ERROR]', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
