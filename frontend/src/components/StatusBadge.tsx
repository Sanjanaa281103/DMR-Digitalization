import React from 'react';
import { RequestStatus, StageStatus } from '../types';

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

export const RequestStatusBadge: React.FC<{ status: RequestStatus; currentStage?: number }> = ({
  status,
  currentStage
}) => {
  const cfg = REQUEST_STATUS_STYLES[status] ?? REQUEST_STATUS_STYLES.DRAFT;
  const stageSuffix =
    status === 'IN_APPROVAL' && currentStage ? ` (Stage ${currentStage}/5)` : '';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${cfg.classes}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
      {stageSuffix}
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
