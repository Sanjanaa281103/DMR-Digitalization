import React from 'react';
import { RequestStatus, StageStatus } from '../types';

const REQUEST_STATUS_STYLES: Record<RequestStatus, { label: string; classes: string }> = {
  DRAFT: {
    label: 'Draft',
    classes: 'bg-slate-100 text-slate-700 border-slate-300'
  },
  IN_APPROVAL: {
    label: 'In Approval',
    classes: 'bg-blue-50 text-blue-800 border-blue-200'
  },
  FINAL_APPROVED: {
    label: 'Final Approved',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200'
  },
  REJECTED: {
    label: 'Rejected',
    classes: 'bg-red-50 text-red-800 border-red-200'
  },
  RETURNED_FOR_CORRECTION: {
    label: 'Returned for Correction',
    classes: 'bg-amber-50 text-amber-800 border-amber-200'
  },
  CANCELLED: {
    label: 'Cancelled',
    classes: 'bg-slate-100 text-slate-500 border-slate-200'
  }
};

const STAGE_STATUS_STYLES: Record<StageStatus, { label: string; classes: string }> = {
  COMPLETED: {
    label: 'Completed',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200'
  },
  APPROVED: {
    label: 'Approved',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200'
  },
  PENDING: {
    label: 'Pending Action',
    classes: 'bg-blue-100 text-blue-900 border-blue-300'
  },
  WAITING: {
    label: 'Waiting',
    classes: 'bg-slate-100 text-slate-600 border-slate-200'
  },
  REJECTED: {
    label: 'Rejected',
    classes: 'bg-red-50 text-red-800 border-red-200'
  },
  SKIPPED: {
    label: 'Halted / Skipped',
    classes: 'bg-slate-100 text-slate-400 border-slate-200'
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
      className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-semibold border ${cfg.classes}`}
    >
      {cfg.label}
      {stageSuffix}
    </span>
  );
};

export const StageStatusBadge: React.FC<{ status: StageStatus }> = ({ status }) => {
  const cfg = STAGE_STATUS_STYLES[status] ?? STAGE_STATUS_STYLES.WAITING;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${cfg.classes}`}
    >
      {cfg.label}
    </span>
  );
};
