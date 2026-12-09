-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isGpsDepartment" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "roleTitle" TEXT NOT NULL,
    "systemRole" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isMockUser" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalMapping" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "deptManagerId" TEXT NOT NULL,
    "deptHodId" TEXT NOT NULL,
    "gpsTlGlId" TEXT NOT NULL,
    "gpsDmId" TEXT NOT NULL,
    "gpsHodId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockPart" (
    "id" TEXT NOT NULL,
    "gpsPartNumber" TEXT NOT NULL,
    "descriptionSpec" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "defaultUnit" TEXT NOT NULL DEFAULT 'Nos',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeNoCounter" (
    "id" TEXT NOT NULL,
    "periodMmYy" TEXT NOT NULL,
    "lastSerial" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeNoCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequest" (
    "id" TEXT NOT NULL,
    "changeNo" TEXT,
    "status" TEXT NOT NULL,
    "currentStage" INTEGER NOT NULL DEFAULT 0,
    "requestType" TEXT,
    "locationDivision" TEXT,
    "line" TEXT,
    "operation" TEXT,
    "purpose" TEXT,
    "purposeOtherDetail" TEXT,
    "changingPoint" TEXT,
    "requesterId" TEXT NOT NULL,
    "requesterDeptId" TEXT NOT NULL,
    "requesterDepartmentName" TEXT NOT NULL,
    "requesterPicEmail" TEXT NOT NULL,
    "rejectionBehavior" TEXT NOT NULL DEFAULT 'stop',
    "submittedAt" TIMESTAMP(3),
    "finalApprovedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangePointItem" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "slNo" INTEGER NOT NULL,
    "gpsPartNumber" TEXT NOT NULL,
    "itemDescriptionSpec" TEXT NOT NULL,
    "presentValue" TEXT NOT NULL,
    "proposedValue" TEXT NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangePointItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalStageRecord" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "stageNumber" INTEGER NOT NULL,
    "stageName" TEXT NOT NULL,
    "expectedRoleLabel" TEXT NOT NULL,
    "assignedApproverId" TEXT,
    "status" TEXT NOT NULL,
    "actedById" TEXT,
    "decision" TEXT,
    "comments" TEXT,
    "actedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalStageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLog" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "changeNo" TEXT NOT NULL,
    "stageNumber" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "messageBody" TEXT NOT NULL,
    "deliveryChannel" TEXT NOT NULL DEFAULT 'DEV_PREVIEW_LOG',
    "status" TEXT NOT NULL DEFAULT 'LOGGED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "changeNo" TEXT,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Department_code_key" ON "Department"("code");
CREATE UNIQUE INDEX "User_employeeCode_key" ON "User"("employeeCode");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "ApprovalMapping_departmentId_key" ON "ApprovalMapping"("departmentId");
CREATE UNIQUE INDEX "MockPart_gpsPartNumber_key" ON "MockPart"("gpsPartNumber");
CREATE UNIQUE INDEX "ChangeNoCounter_periodMmYy_key" ON "ChangeNoCounter"("periodMmYy");
CREATE UNIQUE INDEX "ChangeRequest_changeNo_key" ON "ChangeRequest"("changeNo");
CREATE UNIQUE INDEX "ChangePointItem_requestId_slNo_key" ON "ChangePointItem"("requestId", "slNo");
CREATE UNIQUE INDEX "ApprovalStageRecord_requestId_stageNumber_key" ON "ApprovalStageRecord"("requestId", "stageNumber");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApprovalMapping" ADD CONSTRAINT "ApprovalMapping_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApprovalMapping" ADD CONSTRAINT "ApprovalMapping_deptManagerId_fkey" FOREIGN KEY ("deptManagerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApprovalMapping" ADD CONSTRAINT "ApprovalMapping_deptHodId_fkey" FOREIGN KEY ("deptHodId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApprovalMapping" ADD CONSTRAINT "ApprovalMapping_gpsTlGlId_fkey" FOREIGN KEY ("gpsTlGlId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApprovalMapping" ADD CONSTRAINT "ApprovalMapping_gpsDmId_fkey" FOREIGN KEY ("gpsDmId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApprovalMapping" ADD CONSTRAINT "ApprovalMapping_gpsHodId_fkey" FOREIGN KEY ("gpsHodId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_requesterDeptId_fkey" FOREIGN KEY ("requesterDeptId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChangePointItem" ADD CONSTRAINT "ChangePointItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalStageRecord" ADD CONSTRAINT "ApprovalStageRecord_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalStageRecord" ADD CONSTRAINT "ApprovalStageRecord_assignedApproverId_fkey" FOREIGN KEY ("assignedApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ApprovalStageRecord" ADD CONSTRAINT "ApprovalStageRecord_actedById_fkey" FOREIGN KEY ("actedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
