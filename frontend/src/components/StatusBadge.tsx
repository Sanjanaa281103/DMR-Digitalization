import React from 'react';
import { ApprovalStage, RequestStatus, StageStatus } from '../types';

const WORKFLOW_STAGE_LABELS: Record<number, string> = {
  1: "Requester's Department Manager",
  2: "Requester's Department HOD",
  3: 'GPS Department TL/GL',
  4: 'GPS Department Deputy Manager (DM)',
  5: 'GPS Manager/HOD — Final Approval'
};

export function formatChangeNoDisplay(
  status: RequestStatus,
  changeNo: string | null | undefined
): string {
  if (changeNo) return changeNo;
  switch (status) {
    case 'DRAFT':
      return 'Not Assigned (Draft)';
    case 'IN_APPROVAL':
      return 'Pending GPS TL/GL Approval';
    case 'REJECTED':
    case 'RETURNED_FOR_CORRECTION':
      return 'Not Assigned (Rejected)';
    case 'CANCELLED':
      return 'Not Assigned (Cancelled)';
    default:
      return 'Pending GPS TL/GL Approval';
  }
}

const REQUEST_STATUS_STYLES: Record<
  RequestStatus,
  { label: string; classes: string; dot: string }
> = {
  DRAFT: {
    label: 'Draft',
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
    dot: 'bg-slate-500'
  },
  IN_APPROVAL: {
    label: 'In Approval',
    classes: 'bg-blue-50 text-blue-800 border-blue-200',
    dot: 'bg-blue-600'
  },
  FINAL_APPROVED: {
    label: 'Final Approved',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-600'
  },
  REJECTED: {
    label: 'Rejected',
    classes: 'bg-red-50 text-red-800 border-red-200',
    dot: 'bg-red-600'
  },
  RETURNED_FOR_CORRECTION: {
    label: 'Returned for Correction',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-600'
  },
  CANCELLED: {
    label: 'Cancelled',
    classes: 'bg-slate-100 text-slate-500 border-slate-200',
    dot: 'bg-slate-400'
  }
};

const STAGE_STATUS_STYLES: Record<StageStatus, { label: string; classes: string; dot: string }> = {
  COMPLETED: {
    label: 'Completed',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-600'
  },
  APPROVED: {
    label: 'Approved',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-600'
  },
  PENDING: {
    label: 'Pending Action',
    classes: 'bg-blue-100 text-blue-900 border-blue-300',
    dot: 'bg-blue-700'
  },
  WAITING: {
    label: 'Waiting',
    classes: 'bg-slate-100 text-slate-600 border-slate-200',
    dot: 'bg-slate-400'
  },
  REJECTED: {
    label: 'Rejected',
    classes: 'bg-red-50 text-red-800 border-red-200',
    dot: 'bg-red-600'
  },
  SKIPPED: {
    label: 'Halted / Skipped',
    classes: 'bg-slate-100 text-slate-500 border-slate-200',
    dot: 'bg-slate-400'
  }
};

type DotVisualState = 'approved' | 'current' | 'rejected' | 'grey';

export interface StageDotInfo {
  stageNumber: number;
  stageName: string;
  visual: DotVisualState;
  statusLabel: string;
}

export function resolveSixStepDots(
  status: RequestStatus,
  currentStage = 0,
  approvalStages?: ApprovalStage[]
): StageDotInfo[] {
  const isSubmitted =
    status === 'IN_APPROVAL' ||
    status === 'FINAL_APPROVED' ||
    status === 'REJECTED' ||
    status === 'RETURNED_FOR_CORRECTION';

  const submittedDot: StageDotInfo = {
    stageNumber: 0,
    stageName: 'Request Submitted',
    visual: isSubmitted ? 'approved' : 'grey',
    statusLabel: isSubmitted ? 'Submitted' : 'Not Submitted'
  };

  const byNumber = new Map<number, ApprovalStage>(
    (approvalStages ?? []).map((s) => [s.stageNumber, s])
  );

  const stageDots = [1, 2, 3, 4, 5].map((stageNumber) => {
    const stage = byNumber.get(stageNumber);
    const stageName = stage?.stageName ?? WORKFLOW_STAGE_LABELS[stageNumber] ?? `Stage ${stageNumber}`;

    if (stage) {
      if (stage.status === 'APPROVED' || stage.status === 'COMPLETED') {
        const multiApprovals = stage.stageApprovals ?? [];
        const actorInfo =
          multiApprovals.length > 1
            ? `Approved by ${multiApprovals
                .map(
                  (a) =>
                    `${a.stageRoleTag ? `GPS ${a.stageRoleTag}: ` : ''}${a.actorName}${
                      a.actorEmployeeCode ? ` (${a.actorEmployeeCode})` : ''
                    }`
                )
                .join(' & ')}`
            : stage.actedByName
            ? `Approved by ${stage.actedByName}${
                stage.actedByEmployeeCode ? ` (${stage.actedByEmployeeCode})` : ''
              }`
            : 'Approved';
        return {
          stageNumber,
          stageName,
          visual: 'approved' as const,
          statusLabel: actorInfo
        };
      }
      if (stage.status === 'REJECTED') {
        const actor = stage.actedByName
          ? `Rejected by ${stage.actedByName}${
              stage.actedByEmployeeCode ? ` (${stage.actedByEmployeeCode})` : ''
            }`
          : 'Rejected';
        const reason = stage.comments?.trim() ? ` — ${stage.comments.trim()}` : '';
        return {
          stageNumber,
          stageName,
          visual: 'rejected' as const,
          statusLabel: `${actor}${reason}`
        };
      }
      if (stage.status === 'PENDING') {
        const eligible = stage.assignedApprovers ?? [];
        const approvalsDone = stage.stageApprovals?.length ?? 0;
        let statusLabel = 'Pending Approval';
        if (eligible.length > 1) {
          const names = eligible.map((a) => a.displayName).join(', ');
          statusLabel =
            stage.approvalPolicy === 'ALL_REQUIRED'
              ? `Pending (${approvalsDone}/${eligible.length} approved — All required: ${names})`
              : `Pending (Any 1 of ${eligible.length} eligible: ${names})`;
        } else if (stage.assignedApproverName) {
          statusLabel = `Pending (${stage.assignedApproverName})`;
        }
        return {
          stageNumber,
          stageName,
          visual: 'current' as const,
          statusLabel
        };
      }
      if (stage.status === 'SKIPPED') {
        return {
          stageNumber,
          stageName,
          visual: 'grey' as const,
          statusLabel: 'Not Reached (Halted)'
        };
      }
      return {
        stageNumber,
        stageName,
        visual: 'grey' as const,
        statusLabel: 'Not Reached'
      };
    }

    // Fallback when approvalStages array is omitted
    if (status === 'FINAL_APPROVED') {
      return { stageNumber, stageName, visual: 'approved' as const, statusLabel: 'Approved' };
    }
    if (status === 'REJECTED' || status === 'RETURNED_FOR_CORRECTION') {
      if (stageNumber < currentStage) {
        return { stageNumber, stageName, visual: 'approved' as const, statusLabel: 'Approved' };
      }
      if (stageNumber === currentStage) {
        return { stageNumber, stageName, visual: 'rejected' as const, statusLabel: 'Rejected' };
      }
      return { stageNumber, stageName, visual: 'grey' as const, statusLabel: 'Not Reached (Halted)' };
    }
    if (status === 'IN_APPROVAL') {
      if (stageNumber < currentStage) {
        return { stageNumber, stageName, visual: 'approved' as const, statusLabel: 'Approved' };
      }
      if (stageNumber === currentStage) {
        return { stageNumber, stageName, visual: 'current' as const, statusLabel: 'Pending Approval' };
      }
    }
    return { stageNumber, stageName, visual: 'grey' as const, statusLabel: 'Not Reached' };
  });

  return [submittedDot, ...stageDots];
}

export const ApprovalProgressTracker: React.FC<{
  status: RequestStatus;
  currentStage?: number;
  approvalStages?: ApprovalStage[];
  showLabel?: boolean;
}> = ({ status, currentStage = 0, approvalStages, showLabel = true }) => {
  const dots = resolveSixStepDots(status, currentStage, approvalStages);
  const stageDots = dots.slice(1);
  const rejectedStage = stageDots.find((d) => d.visual === 'rejected');
  const currentDot = stageDots.find((d) => d.visual === 'current');
  const approvedCount = stageDots.filter((d) => d.visual === 'approved').length;
  const activeStageObj = approvalStages?.find((s) => s.stageNumber === currentStage);
  const hasPartialApproval = Boolean(activeStageObj?.stageApprovals?.length);
  const groupSummary = dots
    .map((d) =>
      d.stageNumber === 0
        ? `Request Submitted: ${d.statusLabel}`
        : `Stage ${d.stageNumber} (${d.stageName}): ${d.statusLabel}`
    )
    .join('; ');

  return (
    <div
      className="inline-flex items-center gap-2.5 align-middle leading-none"
      role="group"
      aria-label={`Approval progress: ${groupSummary}`}
    >
      <div className="inline-flex items-center shrink-0" title={groupSummary}>
        {dots.map((dot, idx) => {
          const nextDot = dots[idx + 1];
          const dotClasses =
            dot.visual === 'approved'
              ? 'bg-[#0d9488] border-[#0f766e] ring-2 ring-teal-100/90'
              : dot.visual === 'current'
              ? 'bg-[#185fa8] border-[#0f4c81] ring-2 ring-blue-200'
              : dot.visual === 'rejected'
              ? 'bg-red-600 border-red-700 ring-2 ring-red-200'
              : 'bg-slate-200 border-slate-300';

          const lineClasses =
            nextDot && dot.visual === 'approved' && nextDot.visual === 'approved'
              ? 'bg-[#0d9488]'
              : nextDot && dot.visual === 'approved' && nextDot.visual === 'current'
              ? 'bg-gradient-to-r from-[#0d9488] to-[#185fa8]'
              : nextDot && dot.visual === 'approved' && nextDot.visual === 'rejected'
              ? 'bg-red-400'
              : 'bg-slate-200';

          const tooltip =
            dot.stageNumber === 0
              ? `Request Submitted — ${dot.statusLabel}`
              : `Stage ${dot.stageNumber}: ${dot.stageName} — ${dot.statusLabel}`;

          return (
            <React.Fragment key={dot.stageNumber}>
              <span
                role="img"
                tabIndex={0}
                title={tooltip}
                aria-label={tooltip}
                className={`w-3 h-3 rounded-full border shrink-0 cursor-help transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f4c81] ${dotClasses}`}
              />
              {idx < dots.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`w-3 h-[2px] rounded-full shrink-0 ${lineClasses}`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {showLabel && status === 'FINAL_APPROVED' && (
        <span className="inline-flex items-center justify-center min-w-[86px] h-6 px-2.5 rounded-md text-[11px] font-semibold leading-none bg-emerald-50 text-emerald-800 border border-emerald-200/80 whitespace-nowrap shrink-0">
          Approved
        </span>
      )}

      {showLabel && (status === 'REJECTED' || status === 'RETURNED_FOR_CORRECTION') && (
        <span
          title={
            rejectedStage
              ? `Stage ${rejectedStage.stageNumber}: ${rejectedStage.stageName} — ${rejectedStage.statusLabel}`
              : 'Request rejected'
          }
          className="inline-flex items-center justify-center min-w-[86px] h-6 px-2.5 rounded-md text-[11px] font-semibold leading-none bg-red-50 text-red-800 border border-red-200/90 whitespace-nowrap shrink-0 cursor-help"
        >
          {rejectedStage
            ? `Rejected (S${rejectedStage.stageNumber})`
            : 'Rejected'}
        </span>
      )}

      {showLabel && status === 'IN_APPROVAL' && (
        <span
          title={currentDot ? `Stage ${currentDot.stageNumber}: ${currentDot.statusLabel}` : groupSummary}
          className={`inline-flex items-center justify-center min-w-[86px] h-6 px-2.5 rounded-md text-[11px] font-semibold leading-none border whitespace-nowrap shrink-0 ${
            approvedCount === 0 && !hasPartialApproval
              ? 'bg-sky-50 text-[#0f4c81] border-sky-200/90'
              : 'bg-blue-50 text-[#0f4c81] border-blue-200/90'
          }`}
        >
          {approvedCount === 0 && !hasPartialApproval ? 'Pending' : 'In Progress'}
        </span>
      )}
    </div>
  );
};

export const RequestStatusBadge: React.FC<{
  status: RequestStatus;
  currentStage?: number;
  approvalStages?: ApprovalStage[];
  showLabel?: boolean;
}> = ({ status, currentStage, approvalStages, showLabel = true }) => {
  if (
    status === 'IN_APPROVAL' ||
    status === 'FINAL_APPROVED' ||
    status === 'REJECTED' ||
    status === 'RETURNED_FOR_CORRECTION'
  ) {
    return (
      <ApprovalProgressTracker
        status={status}
        currentStage={currentStage}
        approvalStages={approvalStages}
        showLabel={showLabel}
      />
    );
  }

  const cfg = REQUEST_STATUS_STYLES[status] ?? REQUEST_STATUS_STYLES.DRAFT;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${cfg.classes}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
};

export const StageStatusBadge: React.FC<{ status: StageStatus }> = ({ status }) => {
  const cfg = STAGE_STATUS_STYLES[status] ?? STAGE_STATUS_STYLES.WAITING;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.classes}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
};
