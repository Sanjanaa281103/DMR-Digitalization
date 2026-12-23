import { IntegrationRegistry } from '../integrations/registry';
import { IDataRepository } from '../repositories/types';
import {
  ChangeRequestRecord,
  resolveStageApproverIds,
  StageApprovalDecision,
  UserWithDepartment,
  WORKFLOW_STAGES
} from '../types/domain';
import { AppError } from '../utils/errors';
import {
  approveActionSchema,
  rejectActionSchema,
  zodErrorsToFieldMap
} from '../validators/requestSchemas';
import { AuditService } from './auditService';
import { ChangeNoService } from './changeNoService';
import {
  buildRequestPreviewUrl,
  dispatchNotificationOnce,
  runNotificationTasks,
  sendApprovalRequestPreview
} from './notificationHelper';

export class WorkflowService {
  private readonly auditService: AuditService;
  private readonly changeNoService: ChangeNoService;
  private readonly inFlightApprovals = new Set<string>();

  constructor(
    private readonly repo: IDataRepository,
    private readonly integrations: IntegrationRegistry
  ) {
    this.auditService = new AuditService(repo);
    this.changeNoService = new ChangeNoService(repo);
  }

  async approveStage(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    if (this.inFlightApprovals.has(requestId)) {
      throw new AppError(
        409,
        'An approval action is already in progress for this request. Please wait and refresh.',
        'APPROVAL_IN_PROGRESS'
      );
    }
    this.inFlightApprovals.add(requestId);
    try {
      return await this.executeApproveStage(requestId, rawBody, actor);
    } finally {
      this.inFlightApprovals.delete(requestId);
    }
  }

  private async executeApproveStage(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    const parsed = approveActionSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new AppError(
        400,
        'Invalid approval payload.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }

    const request = await this.repo.getRequestById(requestId);
    if (!request) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }

    if (request.status !== 'IN_APPROVAL') {
      throw new AppError(
        409,
        `Cannot approve request ${request.changeNo ?? request.id} in status "${request.status}".`,
        'INVALID_WORKFLOW_STATE'
      );
    }

    if (request.currentStage < 1 || request.currentStage > 5) {
      throw new AppError(
        409,
        `Invalid active approval stage: ${request.currentStage}.`,
        'INVALID_WORKFLOW_STATE'
      );
    }

    if (
      parsed.data.expectedStage !== undefined &&
      parsed.data.expectedStage !== request.currentStage
    ) {
      throw new AppError(
        409,
        `Out-of-order approval prevented: Stage ${parsed.data.expectedStage} was requested, but request is currently at Stage ${request.currentStage}.`,
        'OUT_OF_ORDER_APPROVAL'
      );
    }

    const activeStage = request.approvalStages.find(
      (s) => s.stageNumber === request.currentStage
    );
    if (!activeStage || activeStage.status !== 'PENDING') {
      throw new AppError(
        409,
        `Stage ${request.currentStage} is not pending approval.`,
        'DUPLICATE_OR_INVALID_STAGE'
      );
    }

    const eligibleApproverIds = resolveStageApproverIds(activeStage);
    if (!actor.isActive || !eligibleApproverIds.includes(actor.id)) {
      throw new AppError(
        403,
        `Forbidden: Only an assigned eligible approver can act on Stage ${request.currentStage} (${activeStage.stageName}).`,
        'UNAUTHORIZED_APPROVER'
      );
    }

    // Ensure all prior stages 1..(currentStage-1) are already APPROVED
    const incompletePrior = request.approvalStages.some(
      (s) => s.stageNumber < request.currentStage && s.status !== 'APPROVED'
    );
    if (incompletePrior) {
      throw new AppError(
        409,
        'Cannot approve stage because an earlier stage is incomplete.',
        'OUT_OF_ORDER_APPROVAL'
      );
    }

    const nowIso = new Date().toISOString();
    const actedStageNumber = request.currentStage;
    const stagePolicy = activeStage.approvalPolicy ?? 'ANY_ONE';
    const existingApprovals = activeStage.stageApprovals ?? [];

    if (
      stagePolicy === 'ALL_REQUIRED' &&
      existingApprovals.some((entry) => entry.actorId === actor.id)
    ) {
      throw new AppError(
        409,
        `Duplicate approval prevented: ${actor.displayName} has already approved Stage ${actedStageNumber}.`,
        'DUPLICATE_APPROVAL'
      );
    }

    const newDecision: StageApprovalDecision = {
      actorId: actor.id,
      actorEmployeeCode: actor.employeeCode,
      actorName: actor.displayName,
      actorRole: actor.roleTitle,
      decision: 'APPROVE',
      comments: parsed.data.comments ?? null,
      actedAt: nowIso
    };
    const nextStageApprovals = [...existingApprovals, newDecision];
    const stageCompleted =
      stagePolicy === 'ANY_ONE' ||
      eligibleApproverIds.every((uid) => nextStageApprovals.some((a) => a.actorId === uid));

    const linkInfo = buildRequestPreviewUrl(request.id);

    if (!stageCompleted) {
      await this.repo.updateApprovalStage(request.id, actedStageNumber, {
        status: 'PENDING',
        stageApprovals: nextStageApprovals
      });

      const partialUpdated = await this.repo.getRequestById(request.id);
      if (!partialUpdated) {
        throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
      }

      await this.auditService.record({
        requestId: request.id,
        changeNo: partialUpdated.changeNo,
        actor,
        action: 'STAGE_PARTIAL_APPROVAL',
        summary: `Recorded approval (${nextStageApprovals.length}/${eligibleApproverIds.length}) for Stage ${actedStageNumber} (${activeStage.stageName}) by ${actor.displayName} (${actor.employeeCode}). Awaiting remaining required approvers.`,
        metadata: {
          stageNumber: actedStageNumber,
          stageName: activeStage.stageName,
          approvalPolicy: stagePolicy,
          actorEmployeeCode: actor.employeeCode,
          approverRole: actor.roleTitle,
          decision: 'APPROVE',
          comments: parsed.data.comments ?? null,
          actedAt: nowIso,
          completedApprovalsCount: nextStageApprovals.length,
          requiredApprovalsCount: eligibleApproverIds.length
        }
      });

      return partialUpdated;
    }

    if (actedStageNumber < 5) {
      const nextStageNumber = actedStageNumber + 1;
      const nextStage = request.approvalStages.find((s) => s.stageNumber === nextStageNumber);
      const nextEligibleIds = nextStage ? resolveStageApproverIds(nextStage) : [];
      if (!nextStage || nextEligibleIds.length === 0) {
        throw new AppError(
          500,
          `Missing approver assignment for Stage ${nextStageNumber}.`,
          'WORKFLOW_INTEGRITY_ERROR'
        );
      }

      // Requirement 5: Generate final Change No. ONLY after successful Stage 3 (GPS TL/GL) approval,
      // and generate it at most once if already assigned.
      let newlyGeneratedChangeNo: string | null = null;
      if (actedStageNumber === 3 && !request.changeNo) {
        newlyGeneratedChangeNo = await this.changeNoService.generateNextChangeNo(new Date());
      }

      // Atomically advance stage and (at Stage 2 -> Stage 3) freeze request business fields
      const updated = await this.repo.commitStageTransition({
        requestId: request.id,
        expectedStage: actedStageNumber,
        actedStagePatch: {
          status: 'APPROVED',
          actedById: actor.id,
          actedByEmployeeCode: actor.employeeCode,
          actedByRole: actor.roleTitle,
          decision: 'APPROVE',
          comments: parsed.data.comments ?? null,
          actedAt: nowIso,
          stageApprovals: nextStageApprovals
        },
        nextStageNumber,
        nextStagePatch: {
          status: 'PENDING'
        },
        requestPatch: {
          currentStage: nextStageNumber,
          ...(newlyGeneratedChangeNo ? { changeNo: newlyGeneratedChangeNo } : {})
        }
      });

      const changeNoLabel = updated.changeNo ?? `Pending-${request.id}`;
      const changeType = updated.requestType ?? 'Change';
      const completedStageLabel = `Stage ${actedStageNumber} — ${activeStage.stageName}`;
      const nextStageLabel = `Stage ${nextStageNumber} — ${nextStage.stageName}`;

      // Resolve ALL eligible approvers for the newly active next stage
      const nextApprovers = (
        await Promise.all(
          nextEligibleIds.map((uid) => this.integrations.directory.getUserById(uid))
        )
      ).filter((u): u is UserWithDepartment => Boolean(u && u.isActive));

      await this.auditService.record({
        requestId: request.id,
        changeNo: updated.changeNo,
        actor,
        action: 'STAGE_APPROVED',
        summary: newlyGeneratedChangeNo
          ? `Approved Stage ${actedStageNumber} (${activeStage.stageName}); generated Change No. ${newlyGeneratedChangeNo} and advanced to Stage ${nextStageNumber} (${WORKFLOW_STAGES[nextStageNumber - 1].stageName}).`
          : `Approved Stage ${actedStageNumber} (${activeStage.stageName}); advanced to Stage ${nextStageNumber} (${WORKFLOW_STAGES[nextStageNumber - 1].stageName}).`,
        metadata: {
          stageNumber: actedStageNumber,
          stageName: activeStage.stageName,
          approvalPolicy: stagePolicy,
          actorEmployeeCode: actor.employeeCode,
          approverRole: actor.roleTitle,
          nextStageNumber,
          decision: 'APPROVE',
          ...(newlyGeneratedChangeNo ? { generatedChangeNo: newlyGeneratedChangeNo } : {}),
          comments: parsed.data.comments ?? null,
          actedAt: nowIso
        }
      });

      // Notify requester of completed stage & notify next-stage approvers without blocking HTTP response in live runtime
      await runNotificationTasks([
        () =>
          dispatchNotificationOnce(this.integrations, {
            requestId: request.id,
            changeNo: changeNoLabel,
            stageNumber: actedStageNumber,
            eventType: 'STAGE_COMPLETED',
            recipientEmail: request.requesterPicEmail,
            recipientName: request.requesterName ?? 'Requester',
            subject: `DMR Approval Update – ${changeType}`,
            messageBody: [
              `Hello ${request.requesterName ?? 'Requester'},`,
              '',
              `Your DMR change request has been approved by ${actor.displayName} (${actor.roleTitle}, ${actor.department.name}) and has progressed to ${nextStageLabel}.`,
              '',
              `Department: ${request.requesterDepartmentName}`,
              `Change Type: ${changeType}`,
              `Approved By: ${actor.displayName} (${actor.roleTitle})`,
              `Completed Stage: ${completedStageLabel}`,
              `Current Stage: ${nextStageLabel}`,
              ...(parsed.data.comments ? [`Comments: ${parsed.data.comments}`] : []),
              '',
              `Open DMR Digitalization: ${linkInfo.url}`,
              '',
              'Thank you,',
              'DMR Digitalization Team'
            ].join('\n')
          }),
        ...nextApprovers.map(
          (nextApprover) => () =>
            sendApprovalRequestPreview(this.integrations, {
              request: updated,
              stageNumber: nextStageNumber,
              stageName: WORKFLOW_STAGES[nextStageNumber - 1].stageName,
              approver: nextApprover,
              previousApprovalStatus: `Stage ${actedStageNumber} (${activeStage.stageName}) approved by ${actor.displayName} at ${nowIso}`
            })
        )
      ]);

      return updated;
    }

    // Stage 5 (GPS Manager/HOD) approved -> verify stages 1..4 are APPROVED before Final Approved
    const priorStages1To4Approved = [1, 2, 3, 4].every(
      (num) =>
        request.approvalStages.find((s) => s.stageNumber === num)?.status === 'APPROVED'
    );
    if (!priorStages1To4Approved) {
      throw new AppError(
        409,
        'Cannot mark Final Approved before all 5 sequential approval stages have completed.',
        'WORKFLOW_INTEGRITY_ERROR'
      );
    }

    const finalUpdated = await this.repo.commitStageTransition({
      requestId: request.id,
      expectedStage: 5,
      actedStagePatch: {
        status: 'APPROVED',
        actedById: actor.id,
        actedByEmployeeCode: actor.employeeCode,
        actedByRole: actor.roleTitle,
        decision: 'APPROVE',
        comments: parsed.data.comments ?? null,
        actedAt: nowIso,
        stageApprovals: nextStageApprovals
      },
      requestPatch: {
        status: 'FINAL_APPROVED',
        currentStage: 5,
        finalApprovedAt: nowIso
      }
    });
    const finalChangeNoLabel = finalUpdated.changeNo ?? request.id;
    const finalChangeType = finalUpdated.requestType ?? 'Change';

    await this.auditService.record({
      requestId: request.id,
      changeNo: finalUpdated.changeNo,
      actor,
      action: 'FINAL_APPROVED',
      summary: `Approved Stage 5 (${activeStage.stageName}). Request ${finalChangeNoLabel} is now Final Approved.`,
      metadata: {
        stageNumber: 5,
        stageName: activeStage.stageName,
        approverRole: actor.roleTitle,
        decision: 'FINAL_APPROVED',
        comments: parsed.data.comments ?? null,
        actedAt: nowIso
      }
    });

    // After Stage 5 approval: send Final Approved notification to the requester
    await runNotificationTasks([
      () =>
        dispatchNotificationOnce(this.integrations, {
          requestId: request.id,
          changeNo: finalChangeNoLabel,
          stageNumber: 5,
          eventType: 'FINAL_APPROVED',
          recipientEmail: request.requesterPicEmail,
          recipientName: request.requesterName ?? 'Requester',
          subject: `DMR Final Approved – ${finalChangeType}`,
          messageBody: [
            `Hello ${request.requesterName ?? 'Requester'},`,
            '',
            `Your DMR change request has received final approval from ${actor.displayName} (${actor.roleTitle}) and is now complete.`,
            '',
            `Department: ${request.requesterDepartmentName}`,
            `Change Type: ${finalChangeType}`,
            `Final Approved By: ${actor.displayName} (${actor.roleTitle})`,
            ...(parsed.data.comments ? [`Comments: ${parsed.data.comments}`] : []),
            '',
            `Open DMR Digitalization: ${linkInfo.url}`,
            '',
            'Thank you,',
            'DMR Digitalization Team'
          ].join('\n')
        })
    ]);

    return finalUpdated;
  }

  async rejectStage(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    if (this.inFlightApprovals.has(requestId)) {
      throw new AppError(
        409,
        'An approval or rejection action is already in progress for this request. Please wait and refresh.',
        'APPROVAL_IN_PROGRESS'
      );
    }
    this.inFlightApprovals.add(requestId);
    try {
      return await this.executeRejectStage(requestId, rawBody, actor);
    } finally {
      this.inFlightApprovals.delete(requestId);
    }
  }

  private async executeRejectStage(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    const parsed = rejectActionSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw new AppError(
        400,
        'Rejection comments are required.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }

    const request = await this.repo.getRequestById(requestId);
    if (!request) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }

    if (request.status !== 'IN_APPROVAL') {
      throw new AppError(
        409,
        `Cannot reject request ${request.changeNo ?? request.id} in status "${request.status}".`,
        'INVALID_WORKFLOW_STATE'
      );
    }

    if (
      parsed.data.expectedStage !== undefined &&
      parsed.data.expectedStage !== request.currentStage
    ) {
      throw new AppError(
        409,
        `Out-of-order rejection prevented: Stage ${parsed.data.expectedStage} was requested, but request is currently at Stage ${request.currentStage}.`,
        'OUT_OF_ORDER_APPROVAL'
      );
    }

    const activeStage = request.approvalStages.find(
      (s) => s.stageNumber === request.currentStage
    );
    if (!activeStage || activeStage.status !== 'PENDING') {
      throw new AppError(
        409,
        `Stage ${request.currentStage} is not pending action.`,
        'DUPLICATE_OR_INVALID_STAGE'
      );
    }

    const eligibleApproverIds = resolveStageApproverIds(activeStage);
    if (!actor.isActive || !eligibleApproverIds.includes(actor.id)) {
      throw new AppError(
        403,
        `Forbidden: Only an assigned eligible approver can reject Stage ${request.currentStage}.`,
        'UNAUTHORIZED_APPROVER'
      );
    }

    const nowIso = new Date().toISOString();
    const nextStatus =
      request.rejectionBehavior === 'return-for-correction'
        ? 'RETURNED_FOR_CORRECTION'
        : 'REJECTED';

    const updated = await this.repo.commitStageTransition({
      requestId: request.id,
      expectedStage: request.currentStage,
      actedStagePatch: {
        status: 'REJECTED',
        actedById: actor.id,
        actedByEmployeeCode: actor.employeeCode,
        actedByRole: actor.roleTitle,
        decision: 'REJECT',
        comments: parsed.data.comments,
        actedAt: nowIso
      },
      skipWaitingStagesAfter: request.currentStage,
      requestPatch: {
        status: nextStatus,
        rejectedAt: nowIso
      }
    });

    // Notify ONLY the requester — never notify subsequent approvers on rejection
    const linkInfo = buildRequestPreviewUrl(request.id);
    const changeNo = request.changeNo ?? `Pending-${request.id}`;
    const rejectChangeType = request.requestType ?? 'Change';
    const rejectedStageLabel = `Stage ${request.currentStage} — ${activeStage.stageName}`;
    const actionVerb =
      nextStatus === 'RETURNED_FOR_CORRECTION' ? 'returned for correction' : 'rejected';
    const subjectVerb =
      nextStatus === 'RETURNED_FOR_CORRECTION' ? 'Returned for Correction' : 'Rejected';

    await this.auditService.record({
      requestId: request.id,
      changeNo: request.changeNo,
      actor,
      action: 'STAGE_REJECTED',
      summary: `Rejected request ${request.changeNo ?? request.id} at Stage ${request.currentStage} (${activeStage.stageName}). Workflow stopped (${nextStatus}).`,
      metadata: {
        stageNumber: request.currentStage,
        stageName: activeStage.stageName,
        approverRole: actor.roleTitle,
        decision: 'REJECT',
        comments: parsed.data.comments,
        actedAt: nowIso,
        rejectionBehavior: request.rejectionBehavior
      }
    });

    await runNotificationTasks([
      () =>
        dispatchNotificationOnce(this.integrations, {
          requestId: request.id,
          changeNo,
          stageNumber: request.currentStage,
          eventType:
            nextStatus === 'RETURNED_FOR_CORRECTION' ? 'RETURNED_FOR_CORRECTION' : 'REJECTED',
          recipientEmail: request.requesterPicEmail,
          recipientName: request.requesterName ?? 'Requester',
          subject: `DMR Request ${subjectVerb} – ${rejectChangeType}`,
          messageBody: [
            `Hello ${request.requesterName ?? 'Requester'},`,
            '',
            `Your DMR change request has been ${actionVerb} at ${rejectedStageLabel} by ${actor.displayName} (${actor.roleTitle}).`,
            '',
            `Department: ${request.requesterDepartmentName}`,
            `Change Type: ${rejectChangeType}`,
            `Rejected At: ${rejectedStageLabel}`,
            `Rejected By: ${actor.displayName} (${actor.roleTitle})`,
            `Rejection Reason: ${parsed.data.comments}`,
            '',
            `Open DMR Digitalization: ${linkInfo.url}`,
            '',
            'Thank you,',
            'DMR Digitalization Team'
          ].join('\n')
        })
    ]);

    return updated;
  }
}
