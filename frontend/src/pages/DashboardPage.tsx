import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  CheckCircle2,
  XCircle,
  FileEdit,
  Inbox,
  ArrowRight
} from 'lucide-react';
import { RequestStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { DashboardSummary } from '../types';

export const DashboardPage: React.FC = () => {
  const { currentUser } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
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
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
        Loading dashboard summary...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-800">
        {error || 'Unable to load dashboard.'}
      </div>
    );
  }

  const statCards = [
    {
      label: 'Pending My Approval',
      value: data.counts.pendingMyApprovalCount,
      icon: Inbox,
      accent: 'border-l-blue-600 text-blue-800',
      to: '/approval-inbox'
    },
    {
      label: 'In Approval Workflow',
      value: data.counts.inApproval,
      icon: Clock,
      accent: 'border-l-navy-700 text-navy-800',
      to: '/my-requests'
    },
    {
      label: 'Final Approved',
      value: data.counts.finalApproved,
      icon: CheckCircle2,
      accent: 'border-l-emerald-600 text-emerald-800',
      to: '/my-requests'
    },
    {
      label: 'Drafts',
      value: data.counts.draft,
      icon: FileEdit,
      accent: 'border-l-slate-500 text-slate-700',
      to: '/my-requests'
    },
    {
      label: 'Rejected / Halted',
      value: data.counts.rejected,
      icon: XCircle,
      accent: 'border-l-red-600 text-red-800',
      to: '/my-requests'
    }
  ];

  return (
    <div className="space-y-6">
      {/* DMR1213.pdf Objective & Information Sharing Banner */}
      <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Dashboard</h2>
            <p className="text-xs text-blue-200 mt-0.5">
              Signed in as <span className="font-semibold text-white">{currentUser?.displayName}</span>{' '}
              &bull; {currentUser?.roleTitle} ({currentUser?.department.name})
            </p>
          </div>
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-navy-800 border border-navy-600 text-blue-100">
            {data.visibilityScope === 'ALL_DEPARTMENTS'
              ? 'Visibility: All Departments (GPS)'
              : `Visibility: ${data.departmentName || currentUser?.department.name} Department Only`}
          </span>
        </div>
        <div className="px-5 py-4 bg-slate-50/70 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 leading-relaxed border-t border-slate-200">
          <div className="bg-white rounded-md border border-slate-200 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-navy-800 mb-1">
              Objective
            </div>
            <p>
              The objective of this form is to standardize the process of part master data change
              requests both temporary and permanent, from users as a result of day to day operation
            </p>
          </div>
          <div className="bg-white rounded-md border border-slate-200 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-navy-800 mb-1">
              Authorization &amp; Evidence
            </div>
            <p>
              This document needs authorization of HODs and acts as a means of information sharing /
              evidence.
            </p>
          </div>
        </div>
      </section>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className={`bg-white rounded-lg border border-slate-200 border-l-4 ${card.accent} p-4 shadow-sm hover:shadow transition-shadow`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {card.label}
                </span>
                <Icon className="w-4 h-4 opacity-80" />
              </div>
              <div className="mt-2 text-2xl font-bold text-navy-900">{card.value}</div>
            </Link>
          );
        })}
      </div>

      {/* Pending Approvals for Me */}
      <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 bg-navy-900 text-white flex items-center justify-between">
          <h3 className="text-sm font-semibold">Pending Approvals Assigned to You</h3>
          <Link to="/approval-inbox" className="text-xs text-blue-200 hover:text-white inline-flex items-center gap-1">
            Open Inbox <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {data.pendingApprovals.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            No requests are currently awaiting your approval.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Change No.</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Department</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Changing Point</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Current Stage</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.pendingApprovals.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                      {req.changeNo || (
                        <span className="font-sans text-xs font-medium text-slate-500">
                          Pending Submission
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{req.requesterDepartmentName}</td>
                    <td className="px-4 py-3 text-slate-700">{req.changingPoint || '—'}</td>
                    <td className="px-4 py-3">
                      <RequestStatusBadge status={req.status} currentStage={req.currentStage} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/requests/${req.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
                      >
                        Review &amp; Act
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Requests */}
      <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-navy-900">Recent Change Requests</h3>
          <span className="text-xs text-slate-500">Total records: {data.counts.total}</span>
        </div>

        {data.recentRequests.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 text-center">No requests recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Change No.</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Type</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Requester</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Department</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Items</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.recentRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                      {req.changeNo || (
                        <span className="font-sans text-xs font-medium text-slate-500">
                          Pending Submission
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{req.requestType || '—'}</td>
                    <td className="px-4 py-3 text-slate-700">{req.requesterName || '—'}</td>
                    <td className="px-4 py-3 text-slate-700">{req.requesterDepartmentName}</td>
                    <td className="px-4 py-3 text-slate-700">{req.items.length}</td>
                    <td className="px-4 py-3">
                      <RequestStatusBadge status={req.status} currentStage={req.currentStage} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/requests/${req.id}`}
                        className="text-navy-700 hover:text-navy-900 font-semibold text-xs underline"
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
