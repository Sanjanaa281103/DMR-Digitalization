import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  CheckCircle2,
  XCircle,
  FileEdit,
  Inbox,
  ArrowRight,
  FolderKanban,
  BookOpen,
  ShieldCheck,
  Building2
} from 'lucide-react';
import { formatChangeNoDisplay, RequestStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { DashboardSummary } from '../types';

export const DashboardPage: React.FC = () => {
  const {
    currentUser,
    isApprover: contextIsApprover,
    canCreateRequest: contextCanCreate,
    isGpsUser: contextIsGps
  } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DashboardSummary>('/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-card">
        <div className="w-7 h-7 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-600">Loading dashboard summary...</p>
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

  const statCards = [
    showApproverSections
      ? {
          label: 'Pending My Approval',
          value: data.counts.pendingMyApprovalCount,
          icon: Inbox,
          borderAccent: 'border-l-blue-600',
          iconBg: 'bg-blue-50 text-blue-700',
          hint: 'Open inbox',
          to: '/approval-inbox'
        }
      : canCreateRequest
      ? {
          label: 'My Requests',
          value: data.counts.myRequestsCount,
          icon: FolderKanban,
          borderAccent: 'border-l-blue-600',
          iconBg: 'bg-blue-50 text-blue-700',
          hint: 'View my requests',
          to: '/my-requests'
        }
      : {
          label: 'Visible Requests',
          value: data.counts.total,
          icon: FolderKanban,
          borderAccent: 'border-l-blue-600',
          iconBg: 'bg-blue-50 text-blue-700',
          hint: 'View all requests',
          to: '/requests'
        },
    {
      label: 'In Approval Workflow',
      value: data.counts.inApproval,
      icon: Clock,
      borderAccent: 'border-l-navy-700',
      iconBg: 'bg-navy-50 text-navy-700',
      hint: 'Track progress',
      to: '/requests?status=IN_APPROVAL'
    },
    {
      label: 'Final Approved',
      value: data.counts.finalApproved,
      icon: CheckCircle2,
      borderAccent: 'border-l-emerald-600',
      iconBg: 'bg-emerald-50 text-emerald-700',
      hint: 'View approved',
      to: '/requests?status=FINAL_APPROVED'
    },
    ...(!isGpsUser && canCreateRequest
      ? [
          {
            label: 'Drafts',
            value: data.counts.draft,
            icon: FileEdit,
            borderAccent: 'border-l-slate-500',
            iconBg: 'bg-slate-100 text-slate-600',
            hint: 'Resume drafts',
            to: '/my-requests?status=DRAFT'
          }
        ]
      : []),
    {
      label: 'Rejected / Halted',
      value: data.counts.rejected,
      icon: XCircle,
      borderAccent: 'border-l-red-600',
      iconBg: 'bg-red-50 text-red-700',
      hint: 'View rejected',
      to: '/requests?status=REJECTED'
    }
  ];

  return (
    <div className="space-y-6">
      {/* Executive Dashboard Header */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-navy-900 tracking-tight">Dashboard</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Welcome, <span className="font-semibold text-navy-900">{currentUser?.displayName}</span>{' '}
            &bull; {currentUser?.roleTitle} ({currentUser?.department.name})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-navy-50 border border-navy-200 text-navy-800">
            <Building2 className="w-3.5 h-3.5 text-navy-600" />
            {data.visibilityScope === 'ALL_DEPARTMENTS'
              ? 'Visibility: All Departments (GPS)'
              : `Visibility: ${data.departmentName || currentUser?.department.name} Dept`}
          </span>
        </div>
      </div>

      {/* DMR1213.pdf Form Objective Information Panel */}
      <section
        aria-labelledby="dmr-objective-heading"
        className="bg-white rounded-xl border border-slate-200 border-l-4 border-l-navy-800 shadow-card overflow-hidden"
      >
        <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-start gap-4">
          <div className="w-10 h-10 rounded-lg bg-navy-50 border border-navy-100 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5 text-navy-700" />
          </div>
          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3
                  id="dmr-objective-heading"
                  className="text-sm font-bold uppercase tracking-wider text-navy-900"
                >
                  Form Objective
                </h3>
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                  DMR1213
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500">
                <span>Year of Establishment: 2016</span>
                <span aria-hidden="true">&bull;</span>
                <span>Retention Period: 5 Years</span>
              </div>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              The objective of this form is to standardize the process of part master data change
              requests both temporary and permanent, from users as a result of day to day operation.
              This document needs authorization of HODs and acts as a means of information sharing /
              evidence.
            </p>
          </div>
        </div>
      </section>

      {/* KPI Summary Cards */}
      <section
        aria-label="Request summary metrics"
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          statCards.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-5'
        } gap-4`}
      >
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className={`group bg-white rounded-xl border border-slate-200 border-l-4 ${card.borderAccent} p-4 shadow-card hover:shadow-card-hover hover:border-slate-300 transition-all duration-150 flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 leading-snug">
                  {card.label}
                </span>
                <div className={`w-8 h-8 rounded-lg ${card.iconBg} flex items-center justify-center shrink-0`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-3xl font-bold text-navy-900 tabular-nums tracking-tight">
                  {card.value}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700 opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                  {card.hint}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </div>
            </Link>
          );
        })}
      </section>

      {/* Pending Approvals for Authorized Approvers ONLY */}
      {showApproverSections && (
        <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
          <div className="px-6 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-300" />
              <h3 className="text-sm font-semibold tracking-tight">
                Pending Approvals Assigned to You
              </h3>
              <span className="ml-1 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/15 text-blue-100 tabular-nums">
                {data.pendingApprovals.length}
              </span>
            </div>
            <Link
              to="/approval-inbox"
              className="text-xs font-semibold text-blue-200 hover:text-white inline-flex items-center gap-1 transition-colors"
            >
              Open Inbox <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {data.pendingApprovals.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto opacity-85" />
              <p className="text-sm font-medium text-slate-700">
                No requests are currently awaiting your approval.
              </p>
              <p className="text-xs text-slate-500">
                Requests appear here sequentially once earlier approval stages are completed.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">Change No.</th>
                    <th className="px-5 py-3 text-left font-semibold">Department</th>
                    <th className="px-5 py-3 text-left font-semibold">Changing Point</th>
                    <th className="px-5 py-3 text-left font-semibold">Current Stage</th>
                    <th className="px-5 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {data.pendingApprovals.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-mono font-semibold text-navy-900 whitespace-nowrap">
                        {req.changeNo || (
                          <span className="font-sans text-xs font-medium text-slate-500">
                            {formatChangeNoDisplay(req.status, req.changeNo)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">{req.requesterDepartmentName}</td>
                      <td className="px-5 py-3.5 text-slate-700 max-w-xs truncate">
                        {req.changingPoint || '—'}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <RequestStatusBadge
                          status={req.status}
                          currentStage={req.currentStage}
                          approvalStages={req.approvalStages}
                        />
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <Link
                          to={`/requests/${req.id}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold shadow-sm transition-colors"
                        >
                          Review &amp; Act
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Recent Change Requests (No Dev Email Preview action) */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-navy-900">Recent Change Requests</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest part master specification change records within your visibility scope
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 text-xs font-semibold text-slate-700 tabular-nums">
              Total records: {data.counts.total}
            </span>
            <Link
              to="/requests"
              className="text-xs font-semibold text-navy-700 hover:text-navy-900 inline-flex items-center gap-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {data.recentRequests.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No requests recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3 text-left font-semibold">Change No.</th>
                  <th className="px-5 py-3 text-left font-semibold">Type</th>
                  <th className="px-5 py-3 text-left font-semibold">Requester</th>
                  <th className="px-5 py-3 text-left font-semibold">Department</th>
                  <th className="px-5 py-3 text-center font-semibold">Items</th>
                  <th className="px-5 py-3 text-left font-semibold">Status</th>
                  <th className="px-5 py-3 text-right font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {data.recentRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-mono font-semibold text-navy-900 whitespace-nowrap">
                      {req.changeNo || (
                        <span className="font-sans text-xs font-medium text-slate-500">
                          {formatChangeNoDisplay(req.status, req.changeNo)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                      {req.requestType || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                      {req.requesterName || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">{req.requesterDepartmentName}</td>
                    <td className="px-5 py-3.5 text-center text-slate-700 tabular-nums">
                      {req.items.length}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <RequestStatusBadge
                        status={req.status}
                        currentStage={req.currentStage}
                        approvalStages={req.approvalStages}
                      />
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <Link
                        to={`/requests/${req.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-md border border-slate-300 bg-white hover:bg-navy-50 hover:border-navy-300 text-navy-800 text-xs font-semibold transition-colors"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
