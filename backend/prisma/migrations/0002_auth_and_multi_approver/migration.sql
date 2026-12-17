-- AlterTable: Multi-approver support on ApprovalMapping
ALTER TABLE "ApprovalMapping"
    ADD COLUMN "gpsTlGlIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "gpsHodIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "stage3ApprovalPolicy" TEXT NOT NULL DEFAULT 'ANY_ONE',
    ADD COLUMN "stage5ApprovalPolicy" TEXT NOT NULL DEFAULT 'ANY_ONE';

-- AlterTable: Multi-approver & audit metadata support on ApprovalStageRecord
ALTER TABLE "ApprovalStageRecord"
    ADD COLUMN "assignedApproverIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "approvalPolicy" TEXT,
    ADD COLUMN "stageApprovals" JSONB,
    ADD COLUMN "actedByEmployeeCode" TEXT,
    ADD COLUMN "actedByRole" TEXT;

-- Backfill single-approver IDs into array columns for existing rows
UPDATE "ApprovalMapping"
SET "gpsTlGlIds" = CASE WHEN "gpsTlGlId" IS NOT NULL THEN ARRAY["gpsTlGlId"] ELSE ARRAY[]::TEXT[] END,
    "gpsHodIds" = CASE WHEN "gpsHodId" IS NOT NULL THEN ARRAY["gpsHodId"] ELSE ARRAY[]::TEXT[] END
WHERE array_length("gpsTlGlIds", 1) IS NULL OR array_length("gpsHodIds", 1) IS NULL;

UPDATE "ApprovalStageRecord"
SET "assignedApproverIds" = CASE WHEN "assignedApproverId" IS NOT NULL THEN ARRAY["assignedApproverId"] ELSE ARRAY[]::TEXT[] END
WHERE array_length("assignedApproverIds", 1) IS NULL;

-- CreateTable: AuthCredential
CREATE TABLE "AuthCredential" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActivated" BOOLEAN NOT NULL DEFAULT false,
    "activatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AuthSession
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "authMode" TEXT NOT NULL DEFAULT 'mock-dev',
    "purpose" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable: PasswordResetToken
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuthCredential_userId_key" ON "AuthCredential"("userId");
CREATE UNIQUE INDEX "AuthCredential_employeeCode_key" ON "AuthCredential"("employeeCode");
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");
CREATE INDEX "AuthSession_userId_purpose_idx" ON "AuthSession"("userId", "purpose");
CREATE INDEX "PasswordResetToken_userId_tokenHash_idx" ON "PasswordResetToken"("userId", "tokenHash");

-- AddForeignKey
ALTER TABLE "AuthCredential" ADD CONSTRAINT "AuthCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
