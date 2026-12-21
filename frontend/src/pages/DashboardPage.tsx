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
  FolderKanban,
  Inbox,
  LucideIcon,
  RotateCcw,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import { getRequestTypeConfig, RequestListTable } from '../components/RequestListTable';
import { formatChangeNoDisplay, RequestStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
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
  const [myRequests, setMyRequests] = useState<ChangeRequest[] | null>(null);
  const [fromDateInput, setFromDateInput] = useState('');
  const [toDateInput, setToDateInput] = useState('');
  const [appliedFromDate, setAppliedFromDate] = useState('');
  const [appliedToDate, setAppliedToDate] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

        const requesterMode = res.canCreateRequest ?? contextCanCreate;
        if (requesterMode) {
          try {
            const mineParams = new URLSearchParams({ scope: 'mine' });
            if (fromDate) mineParams.set('fromDate', fromDate);
            if (toDate) mineParams.set('toDate', toDate);
            if (fromDate || toDate) {
              mineParams.set('tzOffset', String(new Date().getTimezoneOffset()));
            }
            const mine = await apiFetch<{ requests: ChangeRequest[] }>(
              `/requests?${mineParams.toString()}`
            );
            setMyRequests(mine.requests);
          } catch {
            setMyRequests(null);
          }
        } else {
          setMyRequests(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [contextCanCreate]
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
        className="bg-red-50 border border-red-200 rounded-xl p-5 text-sm text-red-800 shadow-card"
      >
        {error || 'Unable to load dashboard.'}
      </div>
    );
  }

  const showApproverSections = data.isApprover ?? contextIsApprover;
  const canCreateRequest = data.canCreateRequest ?? contextCanCreate;
  const isGpsUser = data.isGpsUser ?? contextIsGps;
  const isGpsTlGl = currentUser?.systemRole === 'GPS_TL_GL';
  const isDeptManagerOrHod =
    !isGpsUser &&
    showApproverSections &&
    (currentUser?.systemRole === 'MANAGER' || currentUser?.systemRole === 'HOD');

  const requesterOwnList = canCreateRequest && myRequests ? myRequests : null;
  const requesterCounts = requesterOwnList
    ? {
        total: requesterOwnList.length,
        inApproval: requesterOwnList.filter((r) => r.status === 'IN_APPROVAL').length,
        finalApproved: requesterOwnList.filter((r) => r.status === 'FINAL_APPROVED').length,
        draft: requesterOwnList.filter((r) => r.status === 'DRAFT').length,
        rejected: requesterOwnList.filter(
          (r) => r.status === 'REJECTED' || r.status === 'RETURNED_FOR_CORRECTION'
        ).length
      }
    : {
        total: data.counts.myRequestsCount,
        inApproval: data.counts.inApproval,
        finalApproved: data.counts.finalApproved,
        draft: data.counts.draft,
        rejected: data.counts.rejected
      };

  const buildFilteredLink = (basePath: string, status?: string): string => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (appliedFromDate) params.set('fromDate', appliedFromDate);
    if (appliedToDate) params.set('toDate', appliedToDate);
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const statCards: StatCardConfig[] = canCreateRequest
    ? [
        {
          label: 'My Requests',
          value: requesterCounts.total,
          icon: FolderKanban,
          topBar: 'bg-[#185fa8]',
          iconStyle: 'bg-blue-50 text-[#185fa8] border border-blue-200/80',
          to: buildFilteredLink('/my-requests')
        },
        {
          label: 'Pending Approval',
          value: requesterCounts.inApproval,
          icon: Clock,
          topBar: 'bg-amber-500',
          iconStyle: 'bg-amber-50 text-amber-700 border border-amber-200/80',
          to: buildFilteredLink('/my-requests', 'IN_APPROVAL')
        },
        {
          label: 'Approved',
          value: requesterCounts.finalApproved,
          icon: CheckCircle2,
          topBar: 'bg-emerald-600',
          iconStyle: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
          to: buildFilteredLink('/my-requests', 'FINAL_APPROVED')
        },
        {
          label: 'Drafts',
          value: requesterCounts.draft,
          icon: FileEdit,
          topBar: 'bg-slate-400',
          iconStyle: 'bg-slate-100 text-slate-600 border border-slate-200',
          to: buildFilteredLink('/my-requests', 'DRAFT')
        },
        {
          label: 'Rejected',
          value: requesterCounts.rejected,
          icon: XCircle,
          topBar: 'bg-red-600',
          iconStyle: 'bg-red-50 text-red-700 border border-red-200/80',
          to: buildFilteredLink('/my-requests', 'REJECTED')
        }
      ]
    : showApproverSections
    ? [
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

  const recentRows: ChangeRequest[] = requesterOwnList
    ? requesterOwnList.slice(0, 8)
    : data.recentRequests;
  const recentTotalCount = requesterOwnList ? requesterOwnList.length : data.counts.total;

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
              className="h-9 px-3.5 rounded-lg bg-[#185fa8] hover:bg-[#0f4c81] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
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
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-[#e8eff8] hover:border-navy-200 text-xs font-semibold text-navy-800 inline-flex items-center gap-1.5 transition-colors"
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
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] table-fixed divide-y divide-slate-200 text-sm">
                <colgroup>
                  <col className="w-[21%]" />
                  <col className="w-[12.5%]" />
                  <col className="w-[18.5%]" />
                  <col className="w-[8%]" />
                  <col className="w-[25%]" />
                  <col className="w-[15%]" />
                </colgroup>
                <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-xs uppercase tracking-wider border-b border-[#D2E4EE]">
                  <tr>
                    <th className="pl-5 pr-3 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                      Change No.
                    </th>
                    <th className="px-3 py-3.5 align-middle text-center font-bold whitespace-nowrap">
                      Request Type
                    </th>
                    <th className="px-3.5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                      Department
                    </th>
                    <th className="px-2.5 py-3.5 align-middle text-center font-bold whitespace-nowrap">
                      Items
                    </th>
                    <th className="px-3.5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                      Status
                    </th>
                    <th className="pl-3 pr-5 py-3.5 align-middle text-right font-bold whitespace-nowrap">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 bg-white">
                  {data.pendingApprovals.map((req) => {
                    const typeCfg = getRequestTypeConfig(req.requestType);
                    const changeNoDisplay = formatChangeNoDisplay(req.status, req.changeNo);
                    return (
                      <tr
                        key={req.id}
                        className="bg-white hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="pl-5 pr-3 py-3.5 align-middle whitespace-nowrap truncate">
                          <Link
                            to={`/requests/${req.id}`}
                            className="inline-block max-w-full truncate align-middle text-navy-900 hover:text-[#185fa8] hover:underline"
                            title={changeNoDisplay}
                          >
                            {req.changeNo ? (
                              <span className="font-mono text-[13px] font-bold">{req.changeNo}</span>
                            ) : (
                              <span className="font-sans text-xs font-medium text-slate-500">
                                {changeNoDisplay}
                              </span>
                            )}
                          </Link>
                        </td>
                        <td className="px-3 py-3.5 align-middle text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${typeCfg.pillClasses}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${typeCfg.dotClasses}`}
                              aria-hidden="true"
                            />
                            {req.requestType || '—'}
                          </span>
                        </td>
                        <td
                          className="px-3.5 py-3.5 align-middle text-[13px] text-slate-800 font-medium whitespace-nowrap truncate"
                          title={req.requesterDepartmentName}
                        >
                          {req.requesterDepartmentName}
                        </td>
                        <td className="px-2.5 py-3.5 align-middle text-center whitespace-nowrap">
                          <span className="inline-flex items-center justify-center min-w-[30px] h-6 px-2 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-bold text-navy-900 tabular-nums">
                            {req.items.length}
                          </span>
                        </td>
                        <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                          <RequestStatusBadge
                            status={req.status}
                            currentStage={req.currentStage}
                            approvalStages={req.approvalStages}
                          />
                        </td>
                        <td className="pl-3 pr-5 py-3.5 align-middle text-right whitespace-nowrap">
                          <Link
                            to={`/requests/${req.id}`}
                            className="h-7 px-3 inline-flex items-center justify-center gap-1 rounded-md bg-[#185fa8] hover:bg-[#0f4c81] text-white text-xs font-semibold shadow-sm transition-colors"
                          >
                            {isGpsTlGl ? 'Review & Decide' : 'Review & Act'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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
              {canCreateRequest
                ? 'My Recent Requests'
                : isDeptManagerOrHod
                ? 'Department Recent Requests'
                : 'Recent Requests'}
            </h3>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#e8eff8] text-xs font-bold text-navy-900 border border-navy-200/70 tabular-nums">
              {recentTotalCount}
            </span>
          </div>
          <Link
            to={buildFilteredLink(canCreateRequest ? '/my-requests' : '/requests')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-[#e8eff8] hover:border-navy-200 text-xs font-semibold text-navy-800 inline-flex items-center gap-1.5 transition-colors"
          >
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {recentRows.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            {appliedFromDate || appliedToDate
              ? 'No requests found for the selected reporting period.'
              : canCreateRequest
              ? 'You have not created any requests yet.'
              : 'No requests recorded yet.'}
          </div>
        ) : (
          <RequestListTable requests={recentRows} />
        )}
      </section>
    </div>
  );
};
