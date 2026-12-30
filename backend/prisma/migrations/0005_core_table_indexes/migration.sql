-- Migration 0005: Add indexes on core workflow, notification, and audit query columns (additive only, zero data loss)

-- CreateIndex
CREATE INDEX "ChangeRequest_status_idx" ON "ChangeRequest"("status");

-- CreateIndex
CREATE INDEX "ChangeRequest_requesterId_idx" ON "ChangeRequest"("requesterId");

-- CreateIndex
CREATE INDEX "ChangeRequest_requesterDeptId_idx" ON "ChangeRequest"("requesterDeptId");

-- CreateIndex
CREATE INDEX "ChangeRequest_submittedAt_idx" ON "ChangeRequest"("submittedAt");

-- CreateIndex
CREATE INDEX "ChangeRequest_updatedAt_idx" ON "ChangeRequest"("updatedAt");

-- CreateIndex
CREATE INDEX "ApprovalStageRecord_status_idx" ON "ApprovalStageRecord"("status");

-- CreateIndex
CREATE INDEX "ApprovalStageRecord_assignedApproverId_idx" ON "ApprovalStageRecord"("assignedApproverId");

-- CreateIndex
CREATE INDEX "NotificationLog_requestId_idx" ON "NotificationLog"("requestId");

-- CreateIndex
CREATE INDEX "NotificationLog_eventType_idx" ON "NotificationLog"("eventType");

-- CreateIndex
CREATE INDEX "AuditEvent_requestId_idx" ON "AuditEvent"("requestId");
