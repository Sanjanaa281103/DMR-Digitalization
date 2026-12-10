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

type DotVisualState = 'approved' | 'rejected' | 'grey';

interface StageDotInfo {
  stageNumber: number;
  stageName: string;
  visual: DotVisualState;
  statusLabel: string;
}

function resolveFiveStageDots(
  status: RequestStatus,
  currentStage = 0,
  approvalStages?: ApprovalStage[]
): StageDotInfo[] {
  const byNumber = new Map<number, ApprovalStage>(
    (approvalStages ?? []).map((s) => [s.stageNumber, s])
  );

  return [1, 2, 3, 4, 5].map((stageNumber) => {
    const stage = byNumber.get(stageNumber);
    const stageName = stage?.stageName ?? WORKFLOW_STAGE_LABELS[stageNumber] ?? `Stage ${stageNumber}`;

    if (stage) {
      if (stage.status === 'APPROVED' || stage.status === 'COMPLETED') {
        return {
          stageNumber,
          stageName,
          visual: 'approved',
          statusLabel: stage.actedByName ? `Approved by ${stage.actedByName}` : 'Approved'
        };
      }
      if (stage.status === 'REJECTED') {
        return {
          stageNumber,
          stageName,
          visual: 'rejected',
          statusLabel: stage.actedByName ? `Rejected by ${stage.actedByName}` : 'Rejected'
        };
      }
      if (stage.status === 'PENDING') {
        return {
          stageNumber,
          stageName,
          visual: 'grey',
          statusLabel: 'Pending Approval'
        };
      }
      if (stage.status === 'SKIPPED') {
        return {
          stageNumber,
          stageName,
          visual: 'grey',
          statusLabel: 'Not Reached (Halted)'
        };
      }
      return {
        stageNumber,
        stageName,
        visual: 'grey',
        statusLabel: 'Not Reached'
      };
    }

    // Fallback when approvalStages array is omitted
    if (status === 'FINAL_APPROVED') {
      return { stageNumber, stageName, visual: 'approved', statusLabel: 'Approved' };
    }
    if (status === 'REJECTED' || status === 'RETURNED_FOR_CORRECTION') {
      if (stageNumber < currentStage) {
        return { stageNumber, stageName, visual: 'approved', statusLabel: 'Approved' };
      }
      if (stageNumber === currentStage) {
        return { stageNumber, stageName, visual: 'rejected', statusLabel: 'Rejected' };
      }
      return { stageNumber, stageName, visual: 'grey', statusLabel: 'Not Reached (Halted)' };
    }
    if (status === 'IN_APPROVAL') {
      if (stageNumber < currentStage) {
        return { stageNumber, stageName, visual: 'approved', statusLabel: 'Approved' };
      }
      if (stageNumber === currentStage) {
        return { stageNumber, stageName, visual: 'grey', statusLabel: 'Pending Approval' };
      }
    }
    return { stageNumber, stageName, visual: 'grey', statusLabel: 'Not Reached' };
  });
}

export const ApprovalProgressTracker: React.FC<{
  status: RequestStatus;
  currentStage?: number;
  approvalStages?: ApprovalStage[];
}> = ({ status, currentStage = 0, approvalStages }) => {
  const dots = resolveFiveStageDots(status, currentStage, approvalStages);
  const rejectedStage = dots.find((d) => d.visual === 'rejected');
  const groupSummary = dots
    .map((d) => `Stage ${d.stageNumber} (${d.stageName}): ${d.statusLabel}`)
    .join('; ');

  return (
    <div
      className="inline-flex items-center gap-2"
      role="group"
      aria-label={`Approval progress: ${groupSummary}`}
    >
      <div className="inline-flex items-center" title={groupSummary}>
        {dots.map((dot, idx) => {
          const nextDot = dots[idx + 1];
          const dotClasses =
            dot.visual === 'approved'
              ? 'bg-emerald-600 border-emerald-700'
              : dot.visual === 'rejected'
              ? 'bg-red-600 border-red-700 ring-2 ring-red-200'
              : 'bg-slate-300 border-slate-400';

          const lineClasses =
            nextDot && dot.visual === 'approved' && nextDot.visual === 'approved'
              ? 'bg-emerald-500'
              : nextDot && dot.visual === 'approved' && nextDot.visual === 'rejected'
              ? 'bg-red-400'
              : 'bg-slate-300';

          const tooltip = `Stage ${dot.stageNumber}: ${dot.stageName} — ${dot.statusLabel}`;

          return (
            <React.Fragment key={dot.stageNumber}>
              <span
                tabIndex={0}
                title={tooltip}
                aria-label={tooltip}
                className={`w-3 h-3 rounded-full border shrink-0 transition-colors focus:outline-none focus:ring-2 focus:ring-navy-500 ${dotClasses}`}
              />
              {idx < dots.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`w-3 h-0.5 shrink-0 ${lineClasses}`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {status === 'FINAL_APPROVED' && (
        <span className="text-[11px] font-semibold text-emerald-800 whitespace-nowrap">
          Approved
        </span>
      )}

      {(status === 'REJECTED' || status === 'RETURNED_FOR_CORRECTION') && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-red-50 text-red-800 border border-red-200 whitespace-nowrap">
          {rejectedStage
            ? `Rejected (S${rejectedStage.stageNumber})`
            : 'Rejected'}
        </span>
      )}

      {status === 'IN_APPROVAL' && (
        <span className="sr-only">
          In Approval (Stage {currentStage || 1} of 5 pending)
        </span>
      )}
    </div>
  );
};

export const RequestStatusBadge: React.FC<{
  status: RequestStatus;
  currentStage?: number;
  approvalStages?: ApprovalStage[];
}> = ({ status, currentStage, approvalStages }) => {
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
