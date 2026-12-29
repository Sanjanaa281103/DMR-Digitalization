-- CreateTable: User-managed dropdown master options for Division & Line
CREATE TABLE "DropdownOption" (
    "id" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DropdownOption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DropdownOption_fieldKey_normalizedValue_key" ON "DropdownOption"("fieldKey", "normalizedValue");
CREATE INDEX "DropdownOption_fieldKey_isActive_idx" ON "DropdownOption"("fieldKey", "isActive");

-- AddForeignKey
ALTER TABLE "DropdownOption" ADD CONSTRAINT "DropdownOption_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed default Division & Line options idempotently (preserving any existing request values)
INSERT INTO "DropdownOption" ("id", "fieldKey", "value", "normalizedValue", "isActive")
VALUES
    ('dd-division-gd', 'DIVISION', 'GD', 'GD', true),
    ('dd-division-tnga', 'DIVISION', 'TNGA', 'TNGA', true),
    ('dd-division-common', 'DIVISION', 'Common', 'COMMON', true),
    ('dd-line-head', 'LINE', 'Head', 'HEAD', true),
    ('dd-line-block', 'LINE', 'Block', 'BLOCK', true),
    ('dd-line-crank', 'LINE', 'Crank', 'CRANK', true),
    ('dd-line-common', 'LINE', 'Common', 'COMMON', true)
ON CONFLICT ("fieldKey", "normalizedValue") DO NOTHING;
