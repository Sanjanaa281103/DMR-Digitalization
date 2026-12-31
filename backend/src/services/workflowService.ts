import { IntegrationRegistry } from '../integrations/productionRegistry';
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
import { canBypassApproverEligibility } from './developerAccess';
import {
  ApprovalStageNumber,
  assertUserEligibleForStage,
  isGpsGlDesignation,
  isGpsTlDesignation
} from './stageEligibility';
import {
  buildRequestPreviewUrl,
  dispatchNotificationOnce,
  runNotificationTasks,
  sendApprovalRequestPreview
} from './notificationHelper';

export class WorkflowService {
  private readonly auditService: AuditService;
  private readonly changeNoService: ChangeNoService;
  private readonly requestQueues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly repo: IDataRepository,
    private readonly integrations: IntegrationRegistry
  ) {
    this.auditService = new AuditService(repo);
    this.changeNoService = new ChangeNoService(repo);
  }

  private withRequestLock<T>(requestId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.requestQueues.get(requestId) ?? Promise.resolve();
    const run = previous.then(task, task);
    const cleanup = run.then(
      () => undefined,
      () => undefined
    );
    this.requestQueues.set(requestId, cleanup);
    cleanup.finally(() => {
      if (this.requestQueues.get(requestId) === cleanup) {
        this.requestQueues.delete(requestId);
      }
    });
    return run;
  }

  async approveStage(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    return this.withRequestLock(requestId, () => this.executeApproveStage(requestId, rawBody, actor));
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
    const stagePolicy =
      actedStageNumber === 3 ? 'ALL_REQUIRED' : activeStage.approvalPolicy ?? 'ANY_ONE';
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

    let stageRoleTag: 'TL' | 'GL' | undefined;
    if (actedStageNumber === 3) {
      if (isGpsTlDesignation(actor.roleTitle) && !isGpsGlDesignation(actor.roleTitle)) {
        stageRoleTag = 'TL';
      } else if (isGpsGlDesignation(actor.roleTitle) && !isGpsTlDesignation(actor.roleTitle)) {
        stageRoleTag = 'GL';
      } else {
        const idx = eligibleApproverIds.indexOf(actor.id);
        stageRoleTag = idx === 1 ? 'GL' : 'TL';
      }
    }

    const newDecision: StageApprovalDecision = {
      actorId: actor.id,
      actorEmployeeCode: actor.employeeCode,
      actorName: actor.displayName,
      actorRole: actor.roleTitle,
      ...(stageRoleTag ? { stageRoleTag } : {}),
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
      let nextStagePreAssignUser: UserWithDepartment | null = null;
      if (actedStageNumber < 5 && parsed.data.nextApproverEmployeeCode) {
        const nextStageNum = actedStageNumber + 1;
        nextStagePreAssignUser = await this.integrations.directory.getUserByEmployeeCode(
          parsed.data.nextApproverEmployeeCode
        );
        if (!nextStagePreAssignUser || !nextStagePreAssignUser.isActive) {
          throw new AppError(
            400,
            `Selected next-stage approver "${parsed.data.nextApproverEmployeeCode}" was not found or is inactive.`,
            'VALIDATION_ERROR',
            { nextApproverEmployeeCode: 'Select a valid active employee for the next stage.' }
          );
        }
        try {
          await assertUserEligibleForStage({
            user: nextStagePreAssignUser,
            stageNumber: nextStageNum as ApprovalStageNumber,
            integrations: this.integrations,
            requesterDepartment: null,
            fieldName: 'nextApproverEmployeeCode'
          });
        } catch (err) {
          if (
            canBypassApproverEligibility(actor) &&
            err instanceof AppError &&
            err.code === 'INELIGIBLE_STAGE_APPROVER'
          ) {
            await this.auditService.record({
              requestId: request.id,
              changeNo: request.changeNo,
              actor,
              action: 'ELIGIBILITY_OVERRIDE_FOR_TESTING',
              summary: `Authorized developer testing override on Stage ${nextStageNum} pre-assignment by ${actor.displayName} (${actor.employeeCode}): ${nextStagePreAssignUser.displayName} (${nextStagePreAssignUser.employeeCode}, ${nextStagePreAssignUser.roleTitle}).`,
              metadata: {
                reason: 'Authorized non-production developer testing override',
                stageNumber: nextStageNum,
                employeeCode: nextStagePreAssignUser.employeeCode,
                originalError: err.message
              }
            });
          } else {
            throw err;
          }
        }
      }

      const partialUpdated = await this.repo.recordPartialStageApproval({
        requestId: request.id,
        expectedStage: actedStageNumber,
        decision: newDecision,
        ...(nextStagePreAssignUser
          ? {
              nextStageNumber: actedStageNumber + 1,
              nextStagePatch: {
                assignedApproverId: nextStagePreAssignUser.id,
                assignedApproverIds: [nextStagePreAssignUser.id],
                approvalPolicy: 'ANY_ONE'
              }
            }
          : {})
      });

      await this.auditService.record({
        requestId: request.id,
        changeNo: partialUpdated.changeNo,
        actor,
        action: 'STAGE_PARTIAL_APPROVAL',
        summary: `Recorded ${stageRoleTag ? `GPS ${stageRoleTag} ` : ''}approval (${nextStageApprovals.length}/${eligibleApproverIds.length}) for Stage ${actedStageNumber} (${activeStage.stageName}) by ${actor.displayName} (${actor.employeeCode}). Awaiting remaining required approver(s).`,
        metadata: {
          stageNumber: actedStageNumber,
          stageName: activeStage.stageName,
          stageRoleTag: stageRoleTag ?? null,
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
      if (!nextStage) {
        throw new AppError(
          500,
          `Missing approver assignment for Stage ${nextStageNumber}.`,
          'WORKFLOW_INTEGRITY_ERROR'
        );
      }

      let selectedNextUsers: UserWithDepartment[] = [];
      let nextStagePolicy: 'ANY_ONE' | 'ALL_REQUIRED' | undefined;

      if (nextStageNumber === 3) {
        const tlCode =
          parsed.data.nextGpsTlEmployeeCode?.trim() ||
          parsed.data.nextApproverEmployeeCodes?.[0]?.trim() ||
          '';
        const glCode =
          parsed.data.nextGpsGlEmployeeCode?.trim() ||
          parsed.data.nextApproverEmployeeCodes?.[1]?.trim() ||
          '';

        if (tlCode || glCode || parsed.data.nextApproverEmployeeCode) {
          if (!tlCode || !glCode) {
            throw new AppError(
              400,
              'Both GPS TL and GPS GL must be selected for Stage 3 approval.',
              'NEXT_APPROVER_REQUIRED',
              {
                ...(!tlCode ? { nextGpsTlEmployeeCode: 'Select an eligible GPS TL.' } : {}),
                ...(!glCode ? { nextGpsGlEmployeeCode: 'Select an eligible GPS GL.' } : {})
              }
            );
          }

          const [tlUser, glUser] = await Promise.all([
            this.integrations.directory.getUserByEmployeeCode(tlCode),
            this.integrations.directory.getUserByEmployeeCode(glCode)
          ]);
          if (!tlUser || !tlUser.isActive) {
            throw new AppError(
              400,
              `Selected GPS TL "${tlCode}" was not found or is inactive.`,
              'VALIDATION_ERROR',
              { nextGpsTlEmployeeCode: 'Select a valid active GPS TL.' }
            );
          }
          if (!glUser || !glUser.isActive) {
            throw new AppError(
              400,
              `Selected GPS GL "${glCode}" was not found or is inactive.`,
              'VALIDATION_ERROR',
              { nextGpsGlEmployeeCode: 'Select a valid active GPS GL.' }
            );
          }
          if (tlUser.id === glUser.id) {
            if (!canBypassApproverEligibility(actor)) {
              throw new AppError(
                400,
                'GPS TL and GPS GL must be two different employees.',
                'VALIDATION_ERROR',
                { nextGpsGlEmployeeCode: 'Select a different employee for GPS GL.' }
              );
            }
            await this.auditService.record({
              requestId: request.id,
              changeNo: request.changeNo,
              actor,
              action: 'ELIGIBILITY_OVERRIDE_FOR_TESTING',
              summary: `Authorized developer testing override on Stage 3 dual-role selection by ${actor.displayName} (${actor.employeeCode}): assigned ${tlUser.displayName} (${tlUser.employeeCode}) to both GPS TL and GPS GL.`,
              metadata: {
                reason:
                  'Authorized non-production developer testing override (same employee selected for GPS TL & GPS GL)',
                stageNumber: 3,
                employeeCode: tlUser.employeeCode
              }
            });
          }

          const checkStage3 = async (
            user: UserWithDepartment,
            stage3Role: 'TL' | 'GL',
            fieldName: string
          ) => {
            try {
              await assertUserEligibleForStage({
                user,
                stageNumber: 3,
                stage3Role,
                integrations: this.integrations,
                fieldName
              });
            } catch (err) {
              if (
                canBypassApproverEligibility(actor) &&
                err instanceof AppError &&
                err.code === 'INELIGIBLE_STAGE_APPROVER'
              ) {
                await this.auditService.record({
                  requestId: request.id,
                  changeNo: request.changeNo,
                  actor,
                  action: 'ELIGIBILITY_OVERRIDE_FOR_TESTING',
                  summary: `Authorized developer testing override on Stage 3 (${stage3Role}) selection by ${actor.displayName} (${actor.employeeCode}): ${user.displayName} (${user.employeeCode}, ${user.roleTitle}).`,
                  metadata: {
                    reason: 'Authorized non-production developer testing override',
                    stageNumber: 3,
                    stage3Role,
                    employeeCode: user.employeeCode,
                    originalError: err.message
                  }
                });
                return;
              }
              throw err;
            }
          };

          await Promise.all([
            checkStage3(tlUser, 'TL', 'nextGpsTlEmployeeCode'),
            checkStage3(glUser, 'GL', 'nextGpsGlEmployeeCode')
          ]);

          selectedNextUsers = [tlUser, glUser];
          nextStagePolicy = 'ALL_REQUIRED';
        }
      } else if (parsed.data.nextApproverEmployeeCode) {
        const selectedNextUser = await this.integrations.directory.getUserByEmployeeCode(
          parsed.data.nextApproverEmployeeCode
        );
        if (!selectedNextUser || !selectedNextUser.isActive) {
          throw new AppError(
            400,
            `Selected next-stage approver "${parsed.data.nextApproverEmployeeCode}" was not found or is inactive.`,
            'VALIDATION_ERROR',
            { nextApproverEmployeeCode: 'Select a valid active employee for the next stage.' }
          );
        }

        const requesterDept =
          nextStageNumber <= 2 && request.requesterDeptId
            ? await this.integrations.directory.getDepartmentById(request.requesterDeptId)
            : null;
        try {
          await assertUserEligibleForStage({
            user: selectedNextUser,
            stageNumber: nextStageNumber as ApprovalStageNumber,
            integrations: this.integrations,
            requesterDepartment: requesterDept,
            fieldName: 'nextApproverEmployeeCode'
          });
        } catch (err) {
          if (
            canBypassApproverEligibility(actor) &&
            err instanceof AppError &&
            err.code === 'INELIGIBLE_STAGE_APPROVER'
          ) {
            await this.auditService.record({
              requestId: request.id,
              changeNo: request.changeNo,
              actor,
              action: 'ELIGIBILITY_OVERRIDE_FOR_TESTING',
              summary: `Authorized developer testing override on Stage ${nextStageNumber} selection by ${actor.displayName} (${actor.employeeCode}): ${selectedNextUser.displayName} (${selectedNextUser.employeeCode}, ${selectedNextUser.roleTitle}).`,
              metadata: {
                reason: 'Authorized non-production developer testing override',
                stageNumber: nextStageNumber,
                employeeCode: selectedNextUser.employeeCode,
                originalError: err.message
              }
            });
          } else {
            throw err;
          }
        }
        selectedNextUsers = [selectedNextUser];
        nextStagePolicy = 'ANY_ONE';
      }

      const nextEligibleIds =
        selectedNextUsers.length > 0
          ? selectedNextUsers.map((u) => u.id)
          : resolveStageApproverIds(nextStage);

      const allowDevSingleTesterStage3 =
        canBypassApproverEligibility(actor) && nextEligibleIds.length === 1;
      if (nextStageNumber === 3 && nextEligibleIds.length < 2 && !allowDevSingleTesterStage3) {
        throw new AppError(
          400,
          'Please select both GPS TL and GPS GL approvers for Stage 3 before approving.',
          'NEXT_APPROVER_REQUIRED',
          {
            nextGpsTlEmployeeCode: 'Select an eligible GPS TL.',
            nextGpsGlEmployeeCode: 'Select an eligible GPS GL.'
          }
        );
      }

      if (nextEligibleIds.length === 0) {
        throw new AppError(
          400,
          'Please select the next-stage approver before approving.',
          'NEXT_APPROVER_REQUIRED',
          { nextApproverEmployeeCode: 'Please select the next-stage approver before approving.' }
        );
      }

      // Generate final Change No. ONLY after Stage 3 (both GPS TL and GPS GL) completes,
      // inside the exact same atomic repository/DB transaction as advancing Stage 3 -> Stage 4,
      // so a failed transition rolls back without consuming a serial number.
      const allocateChangeNo =
        actedStageNumber === 3 && !request.changeNo
          ? this.changeNoService.buildAllocationPeriod(new Date())
          : undefined;

      const runTransition = () =>
        this.repo.commitStageTransition({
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
            status: 'PENDING',
            ...(selectedNextUsers.length > 0
              ? {
                  assignedApproverId: selectedNextUsers[0].id,
                  assignedApproverIds: selectedNextUsers.map((u) => u.id),
                  approvalPolicy: nextStagePolicy ?? 'ANY_ONE'
                }
              : nextStageNumber === 3
              ? { approvalPolicy: 'ALL_REQUIRED' }
              : {})
          },
          requestPatch: {
            currentStage: nextStageNumber
          },
          ...(allocateChangeNo ? { allocateChangeNo } : {})
        });

      // Atomically advance stage and (at Stage 3 -> Stage 4) allocate + assign Change No.
      const updated = allocateChangeNo
        ? await this.changeNoService.runSerialized(runTransition)
        : await runTransition();

      const newlyGeneratedChangeNo =
        allocateChangeNo && updated.changeNo && updated.changeNo !== request.changeNo
          ? updated.changeNo
          : null;

      const changeNoLabel = updated.changeNo ?? `Pending-${request.id}`;

      // Resolve only the selected approver(s) (or existing stage eligible approver(s) if not overridden)
      const nextApprovers =
        selectedNextUsers.length > 0
          ? selectedNextUsers
          : (
              await Promise.all(
                nextEligibleIds.map((uid) => this.integrations.directory.getUserById(uid))
              )
            ).filter((u): u is UserWithDepartment => Boolean(u && u.isActive));

      const selectedNextSingle = selectedNextUsers.length === 1 ? selectedNextUsers[0] : null;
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
          ...(selectedNextSingle
            ? {
                nextApproverEmployeeCode: selectedNextSingle.employeeCode,
                nextApproverName: selectedNextSingle.displayName
              }
            : selectedNextUsers.length > 1
            ? {
                nextApprovers: selectedNextUsers.map((u) => ({
                  employeeCode: u.employeeCode,
                  displayName: u.displayName
                }))
              }
            : {}),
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
            subject: 'DMR Approval Update',
            messageBody: [
              `Hello ${request.requesterName ?? 'Requester'},`,
              '',
              `Your DMR change request has been approved by ${actor.displayName} and has moved forward in the approval workflow.`,
              '',
              'Please open the application using the link below to view the latest status.',
              '',
              `DMR Sheet: ${linkInfo.url}`,
              '',
              'Thank you,',
              'IS DIGITALISATION'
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
          subject: 'DMR Final Approved',
          messageBody: [
            `Hello ${request.requesterName ?? 'Requester'},`,
            '',
            'Your DMR change request has received final approval and is now complete.',
            '',
            'Please open the application using the link below to view the completed request.',
            '',
            `DMR Sheet: ${linkInfo.url}`,
            '',
            'Thank you,',
            'IS DIGITALISATION'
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
    return this.withRequestLock(requestId, () => this.executeRejectStage(requestId, rawBody, actor));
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
          subject: `DMR Request ${subjectVerb}`,
          messageBody: [
            `Hello ${request.requesterName ?? 'Requester'},`,
            '',
            `Your DMR change request has been ${actionVerb} by ${actor.displayName}.`,
            '',
            `Comments: ${parsed.data.comments}`,
            '',
            'Please open the application using the link below to view the details.',
            '',
            `DMR Sheet: ${linkInfo.url}`,
            '',
            'Thank you,',
            'IS DIGITALISATION'
          ].join('\n')
        })
    ]);

    return updated;
  }
}
