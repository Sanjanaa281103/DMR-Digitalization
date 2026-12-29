-- Migration 0004: Persist verification code purpose/failed-attempt lockout and auth rate limiting in PostgreSQL

-- AlterTable
ALTER TABLE "AuthSession" ALTER COLUMN "authMode" SET DEFAULT 'password';

-- AlterTable
ALTER TABLE "PasswordResetToken"
ADD COLUMN     "purpose" TEXT NOT NULL DEFAULT 'RESET',
ADD COLUMN     "failedAttempts" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "AuthRateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthRateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_purpose_usedAt_idx" ON "PasswordResetToken"("userId", "purpose", "usedAt");

-- CreateIndex
CREATE INDEX "AuthRateLimit_expiresAt_idx" ON "AuthRateLimit"("expiresAt");
