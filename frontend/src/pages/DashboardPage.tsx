import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FileEdit,
  FileSpreadsheet,
  FolderKanban,
  Inbox,
  Loader2,
  LucideIcon,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle
} from 'lucide-react';
import { ApprovalQueueTable } from '../components/ApprovalQueueTable';
import { RequestListTable } from '../components/RequestListTable';
import { useAuth } from '../context/AuthContext';
import { apiFetch, downloadRequestsExcel } from '../services/apiClient';
import { ChangeRequest, DashboardSummary } from '../types';
import { validateDateRangeInputs } from '../utils/requestValidation';

interface StatCardConfig {
  label: string;
  value: number;
  icon: LucideIcon;
  topBar: string;
  iconStyle: string;
  emphasize?: boolean;
  to: string;
}

export const DashboardPage: React.FC = () => {
  const {
    currentUser,
    isApprover: contextIsApprover,
    canCreateRequest: contextCanCreate,
    isGpsUser: contextIsGps
  } = useAuth();

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [fromDateInput, setFromDateInput] = useState('');
  const [toDateInput, setToDateInput] = useState('');
  const [appliedFromDate, setAppliedFromDate] = useState('');
  const [appliedToDate, setAppliedToDate] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFromDate, setExportFromDate] = useState('');
  const [exportToDate, setExportToDate] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (fromDate: string, toDate: string, isInitial: boolean) => {
      if (isInitial) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams();
        if (fromDate) params.set('fromDate', fromDate);
        if (toDate) params.set('toDate', toDate);
        if (fromDate || toDate) {
          params.set('tzOffset', String(new Date().getTimezoneOffset()));
        }
        const qs = params.toString();
        const res = await apiFetch<DashboardSummary>(`/dashboard${qs ? `?${qs}` : ''}`);
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    loadDashboard(appliedFromDate, appliedToDate, !data);
  }, [currentUser?.id, appliedFromDate, appliedToDate, loadDashboard]);

  const handleApplyDateFilter = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateDateRangeInputs(fromDateInput, toDateInput);
    if (validationErr) {
      setDateError(validationErr);
      return;
    }
    setDateError(null);
    setAppliedFromDate(fromDateInput);
    setAppliedToDate(toDateInput);
  };

  const handleResetDateFilter = () => {
    setDateError(null);
    setFromDateInput('');
    setToDateInput('');
    setAppliedFromDate('');
    setAppliedToDate('');
  };

  const handleOpenExportModal = () => {
    setExportError(null);
    setExportFromDate(appliedFromDate || fromDateInput);
    setExportToDate(appliedToDate || toDateInput);
    setExportModalOpen(true);
  };

  const handleExportExcel = async (e: React.FormEvent) => {
    e.preventDefault();
    const rangeErr = validateDateRangeInputs(exportFromDate, exportToDate);
    if (rangeErr) {
      setExportError(rangeErr);
      return;
    }
    setExportError(null);
    setExportNotice(null);
    setExportingExcel(true);
    try {
      const res = await downloadRequestsExcel({
        fromDate: exportFromDate || undefined,
        toDate: exportToDate || undefined,
        scope: 'all'
      });
      setExportModalOpen(false);
      setExportNotice(
        res.rowCount === 0
          ? `Exported ${res.filename} (0 matching requests in the selected date range).`
          : `Exported ${res.rowCount} request(s) to ${res.filename}.`
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export Excel file.');
    } finally {
      setExportingExcel(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-card">
        <div className="w-7 h-7 rounded-full border-2 border-blue-200 border-t-[#185fa8] animate-spin mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-600">Loading dashboard...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 bg-red-50 border border-red-200 rounded-xl p-5 text-sm text-red-800 shadow-card"
      >
        <span className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          {error || 'Unable to load dashboard.'}
        </span>
        <button
          type="button"
          onClick={() => loadDashboard(appliedFromDate, appliedToDate, true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100/60 transition-colors shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Retry
        </button>
      </div>
    );
  }

  const showApproverSections = data.isApprover ?? contextIsApprover;
  const canCreateRequest = data.canCreateRequest ?? contextCanCreate;
  const isGpsUser = data.isGpsUser ?? contextIsGps;
  const isGpsTlGl = currentUser?.systemRole === 'GPS_TL_GL';
  const isDeptManagerOrHod =
    !isGpsUser &&
    showApproverSections;

  const requesterOnlyMode = canCreateRequest && !showApproverSections && !isGpsUser;

  const buildFilteredLink = (basePath: string, status?: string): string => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (appliedFromDate) params.set('fromDate', appliedFromDate);
    if (appliedToDate) params.set('toDate', appliedToDate);
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const statCards: StatCardConfig[] = showApproverSections
    ? [
        ...(canCreateRequest
          ? [
              {
                label: 'My Requests',
                value: data.counts.myRequestsCount,
                icon: FolderKanban,
                topBar: 'bg-[#0f4c81]',
                iconStyle: 'bg-blue-50 text-[#0f4c81] border border-blue-200/80',
                to: buildFilteredLink('/my-requests')
              }
            ]
          : []),
        {
          label: isGpsTlGl ? 'Pending GPS TL/GL Review' : 'Pending Approval',
          value: data.counts.pendingMyApprovalCount,
          icon: Inbox,
          topBar: 'bg-amber-500',
          iconStyle: 'bg-amber-50 text-amber-700 border border-amber-200/80',
          emphasize: data.counts.pendingMyApprovalCount > 0,
          to: '/approval-inbox'
        },
        {
          label: 'In Approval',
          value: data.counts.inApproval,
          icon: Clock,
          topBar: 'bg-[#185fa8]',
          iconStyle: 'bg-blue-50 text-[#185fa8] border border-blue-200/80',
          to: buildFilteredLink('/requests', 'IN_APPROVAL')
        },
        {
          label: 'Approved',
          value: data.counts.finalApproved,
          icon: CheckCircle2,
          topBar: 'bg-emerald-600',
          iconStyle: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
          to: buildFilteredLink('/requests', 'FINAL_APPROVED')
        },
        {
          label: 'Rejected',
          value: data.counts.rejected,
          icon: XCircle,
          topBar: 'bg-red-600',
          iconStyle: 'bg-red-50 text-red-700 border border-red-200/80',
          to: buildFilteredLink('/requests', 'REJECTED')
        }
      ]
    : requesterOnlyMode
    ? [
        {
          label: 'My Requests',
          value: data.counts.myRequestsCount,
          icon: FolderKanban,
          topBar: 'bg-[#185fa8]',
          iconStyle: 'bg-blue-50 text-[#185fa8] border border-blue-200/80',
          to: buildFilteredLink('/my-requests')
        },
        {
          label: 'Pending Approval',
          value: data.counts.inApproval,
          icon: Clock,
          topBar: 'bg-amber-500',
          iconStyle: 'bg-amber-50 text-amber-700 border border-amber-200/80',
          to: buildFilteredLink('/requests', 'IN_APPROVAL')
        },
        {
          label: 'Approved',
          value: data.counts.finalApproved,
          icon: CheckCircle2,
          topBar: 'bg-emerald-600',
          iconStyle: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
          to: buildFilteredLink('/requests', 'FINAL_APPROVED')
        },
        {
          label: 'Drafts',
          value: data.counts.draft,
          icon: FileEdit,
          topBar: 'bg-slate-400',
          iconStyle: 'bg-slate-100 text-slate-600 border border-slate-200',
          to: buildFilteredLink('/my-requests', 'DRAFT')
        },
        {
          label: 'Rejected',
          value: data.counts.rejected,
          icon: XCircle,
          topBar: 'bg-red-600',
          iconStyle: 'bg-red-50 text-red-700 border border-red-200/80',
          to: buildFilteredLink('/requests', 'REJECTED')
        }
      ]
    : [
        {
          label: 'All Requests',
          value: data.counts.total,
          icon: FolderKanban,
          topBar: 'bg-[#185fa8]',
          iconStyle: 'bg-blue-50 text-[#185fa8] border border-blue-200/80',
          to: buildFilteredLink('/requests')
        },
        {
          label: 'In Approval',
          value: data.counts.inApproval,
          icon: Clock,
          topBar: 'bg-amber-500',
          iconStyle: 'bg-amber-50 text-amber-700 border border-amber-200/80',
          to: buildFilteredLink('/requests', 'IN_APPROVAL')
        },
        {
          label: 'Approved',
          value: data.counts.finalApproved,
          icon: CheckCircle2,
          topBar: 'bg-emerald-600',
          iconStyle: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
          to: buildFilteredLink('/requests', 'FINAL_APPROVED')
        },
        ...(!isGpsUser
          ? [
              {
                label: 'Drafts',
                value: data.counts.draft,
                icon: FileEdit,
                topBar: 'bg-slate-400',
                iconStyle: 'bg-slate-100 text-slate-600 border border-slate-200',
                to: buildFilteredLink('/requests', 'DRAFT')
              }
            ]
          : []),
        {
          label: 'Rejected',
          value: data.counts.rejected,
          icon: XCircle,
          topBar: 'bg-red-600',
          iconStyle: 'bg-red-50 text-red-700 border border-red-200/80',
          to: buildFilteredLink('/requests', 'REJECTED')
        }
      ];

  const recentRows: ChangeRequest[] = data.recentRequests;
  const recentTotalCount = data.counts.total;

  const approvalSectionTitle = isGpsTlGl
    ? 'Awaiting GPS TL/GL Review & Decision'
    : 'Awaiting Your Approval';

  const cardGridCols =
    statCards.length === 4
      ? 'grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

  return (
    <div className="space-y-3.5">
      {/* DMR1213 Form Objective Information Panel */}
      <section
        aria-labelledby="dmr-objective-heading"
        className="bg-white rounded-xl border border-[#CBD8E8] shadow-[0_2px_10px_-3px_rgba(23,54,93,0.08)] overflow-hidden"
      >
        <div className="px-5 py-3 bg-[#E8EFF8] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#185fa8] text-white flex items-center justify-center shrink-0 shadow-[0_1px_3px_rgba(24,95,168,0.28)]">
              <BookOpen className="w-4 h-4" />
            </div>
            <h3
              id="dmr-objective-heading"
              className="text-[13px] font-bold uppercase tracking-[0.07em] text-[#17365D]"
            >
              Form Objective
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#CBD8E8] shadow-[0_1px_2px_rgba(23,54,93,0.04)] leading-none">
              <span className="text-slate-500 font-medium">Year of Establishment:</span>
              <span className="text-[#17365D] font-bold tabular-nums">2016</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#CBD8E8] shadow-[0_1px_2px_rgba(23,54,93,0.04)] leading-none">
              <span className="text-slate-500 font-medium">Retention Period:</span>
              <span className="text-[#17365D] font-bold">5 Years</span>
            </span>
          </div>
        </div>
        <div className="px-5 py-3.5 sm:py-4 bg-white">
          <p className="text-sm text-[#334155] leading-[1.65]">
            The objective of this form is to standardize the process of part master data change
            requests both temporary and permanent, from users as a result of day to day operation.
            This document needs authorization of HODs and acts as a means of information sharing /
            evidence.
          </p>
        </div>
      </section>

      {/* Reporting Period Date Filter Bar */}
      <section
        aria-label="Dashboard reporting period filter"
        className="bg-white rounded-xl border border-navy-200/80 px-4 py-3 shadow-[0_2px_10px_-3px_rgba(10,22,45,0.06)] space-y-2"
      >
        <form
          onSubmit={handleApplyDateFilter}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#e8eff8] text-[#185fa8] border border-blue-200/70 flex items-center justify-center shrink-0">
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
            <span className="text-xs sm:text-[13px] font-bold text-navy-900">
              Reporting Period
            </span>
            {(appliedFromDate || appliedToDate) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#0f4c81] tabular-nums">
                {appliedFromDate || 'Start'} &ndash; {appliedToDate || 'Present'}
              </span>
            )}
            {(fromDateInput !== appliedFromDate || toDateInput !== appliedToDate) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                Click Apply to filter
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <span>From Date</span>
              <input
                type="date"
                aria-label="From Date"
                value={fromDateInput}
                max={toDateInput || undefined}
                onChange={(e) => {
                  setFromDateInput(e.target.value);
                  if (dateError) setDateError(null);
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-medium text-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8] hover:border-slate-400"
              />
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <span>To Date</span>
              <input
                type="date"
                aria-label="To Date"
                value={toDateInput}
                min={fromDateInput || undefined}
                onChange={(e) => {
                  setToDateInput(e.target.value);
                  if (dateError) setDateError(null);
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-medium text-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8] hover:border-slate-400"
              />
            </label>

            <button
              type="submit"
              disabled={refreshing}
              className="h-9 px-3.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs sm:text-sm font-semibold shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35)] hover:shadow transition-all duration-150 disabled:opacity-50"
            >
              {refreshing ? 'Applying...' : 'Apply'}
            </button>

            {(fromDateInput || toDateInput || appliedFromDate || appliedToDate) && (
              <button
                type="button"
                onClick={handleResetDateFilter}
                disabled={refreshing}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
          </div>
        </form>

        {dateError && (
          <div
            role="alert"
            className="flex items-center gap-1.5 text-xs font-medium text-red-700 pt-0.5"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{dateError}</span>
          </div>
        )}
      </section>

      {/* Summary Metric Cards */}
      <section aria-label="Request summary metrics" className={`grid ${cardGridCols} gap-3.5`}>
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className={`group h-full min-h-[86px] bg-white rounded-xl border shadow-[0_1px_4px_rgba(10,22,45,0.05)] hover:shadow-[0_4px_12px_-2px_rgba(10,22,45,0.09)] transition-all duration-150 overflow-hidden flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
                card.emphasize
                  ? 'border-amber-300/90 ring-1 ring-amber-200/60'
                  : 'border-slate-200/95 hover:border-navy-200'
              }`}
            >
              <div className={`h-[3px] w-full ${card.topBar}`} aria-hidden="true" />
              <div className="px-3.5 py-2.5 flex-1 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 leading-tight">
                    {card.label}
                  </span>
                  <div
                    className={`w-6 h-6 rounded-md ${card.iconStyle} flex items-center justify-center shrink-0`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="text-2xl sm:text-[26px] font-bold text-navy-900 tabular-nums tracking-tight leading-none">
                    {card.value}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#185fa8] group-hover:text-navy-900 group-hover:translate-x-0.5 transition-all shrink-0">
                    View
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </section>

      {/* Priority Approval Queue (Approvers Only) */}
      {showApproverSections && (
        <section className="bg-white rounded-xl border border-navy-200/80 shadow-[0_4px_16px_-4px_rgba(10,22,45,0.08)] overflow-hidden">
          <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-navy-800 text-white flex items-center justify-center shadow-sm">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="text-[15px] font-bold text-navy-900">{approvalSectionTitle}</h3>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                  data.pendingApprovals.length > 0
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                {data.pendingApprovals.length}
              </span>
            </div>
            <Link
              to="/approval-inbox"
              className="w-[116px] py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-[#e8eff8] hover:border-navy-200 text-xs font-semibold text-navy-800 inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
            >
              Open Inbox <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {data.pendingApprovals.length === 0 ? (
            <div className="px-5 py-4 flex items-center gap-2.5 text-xs text-slate-600 bg-slate-50/40">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                No requests are currently awaiting your decision. Items appear here once preceding
                stages approve.
              </span>
            </div>
          ) : (
            <ApprovalQueueTable requests={data.pendingApprovals} />
          )}
        </section>
      )}

      {/* Recent Requests Table — Primary Lower Focal Point */}
      <section className="bg-white rounded-xl border border-navy-200/80 shadow-[0_4px_16px_-4px_rgba(10,22,45,0.08)] overflow-hidden">
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0f4c81] text-white flex items-center justify-center shadow-sm">
              <FolderKanban className="w-4 h-4" />
            </div>
            <h3 className="text-[15px] font-bold text-navy-900">
              {isDeptManagerOrHod ? 'Department Recent Requests' : 'Recent Requests'}
            </h3>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#e8eff8] text-xs font-bold text-navy-900 border border-navy-200/70 tabular-nums">
              {recentTotalCount}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenExportModal}
              className="py-1.5 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Export to Excel
            </button>
            <Link
              to={buildFilteredLink('/requests')}
              className="w-[116px] py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-[#e8eff8] hover:border-navy-200 text-xs font-semibold text-navy-800 inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {exportNotice && (
          <div
            role="status"
            className="mx-5 mt-3 mb-1 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900"
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>{exportNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              aria-label="Dismiss export notice"
              className="text-emerald-700 hover:text-emerald-950 p-0.5 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {recentRows.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            {appliedFromDate || appliedToDate
              ? 'No requests found for the selected reporting period.'
              : 'No requests recorded yet.'}
          </div>
        ) : (
          <RequestListTable requests={recentRows} />
        )}
      </section>

      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-excel-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-3.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <h4 id="export-excel-modal-title" className="text-sm font-bold">
                  Export Requests to Excel (.xlsx)
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                disabled={exportingExcel}
                aria-label="Close Excel export dialog"
                className="text-white/80 hover:text-white p-0.5 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExportExcel} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Select a Start Date and End Date to export <strong>all matching requests</strong>{' '}
                within your authorized scope (leave dates blank to export all available records).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="export-from-date"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Start Date
                  </label>
                  <input
                    id="export-from-date"
                    type="date"
                    value={exportFromDate}
                    max={exportToDate || undefined}
                    onChange={(e) => {
                      setExportFromDate(e.target.value);
                      if (exportError) setExportError(null);
                    }}
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="export-to-date"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    End Date
                  </label>
                  <input
                    id="export-to-date"
                    type="date"
                    value={exportToDate}
                    min={exportFromDate || undefined}
                    onChange={(e) => {
                      setExportToDate(e.target.value);
                      if (exportError) setExportError(null);
                    }}
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8]"
                  />
                </div>
              </div>

              {exportError && (
                <div
                  role="alert"
                  className="flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  <span>{exportError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setExportModalOpen(false)}
                  disabled={exportingExcel}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={exportingExcel}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                >
                  {exportingExcel ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  )}
                  {exportingExcel ? 'Generating .xlsx...' : 'Download Excel (.xlsx)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
