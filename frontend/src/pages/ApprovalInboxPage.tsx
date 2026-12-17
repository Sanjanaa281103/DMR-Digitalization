import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, ArrowRight, CheckCircle } from 'lucide-react';
import { formatChangeNoDisplay, RequestStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { ChangeRequest } from '../types';

export const ApprovalInboxPage: React.FC = () => {
  const { currentUser } = useAuth();
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{ requests: ChangeRequest[] }>('/requests?scope=inbox')
      .then((res) => {
        if (active) setRequests(res.requests);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load approval inbox');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  return (
    <div className="space-y-5">
      <div className="bg-white px-6 py-4 rounded-xl border border-slate-200 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-navy-900 tracking-tight flex items-center gap-2.5">
            <Inbox className="w-5 h-5 text-navy-700" />
            Approval Inbox
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Requests currently awaiting your decision as{' '}
            <span className="font-semibold text-navy-900">{currentUser?.displayName}</span> (
            {currentUser?.roleTitle}).
          </p>
        </div>
        {!loading && (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-navy-50 text-navy-800 border border-navy-200 tabular-nums">
            {requests.length} Pending
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-6 h-6 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto" />
            <p className="text-sm text-slate-500">Checking pending approvals...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CheckCircle className="w-9 h-9 text-emerald-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">Your Approval Inbox is clear.</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              You only receive items here when the preceding sequential stage has been approved and
              the request reaches your assigned stage.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-[11.5px] uppercase tracking-[0.3px] border-b border-[#D2E4EE]">
                <tr>
                  <th className="px-5 py-3.5 align-middle text-left font-semibold">Change No.</th>
                  <th className="px-5 py-3.5 align-middle text-left font-semibold">Requester</th>
                  <th className="px-5 py-3.5 align-middle text-left font-semibold">Department</th>
                  <th className="px-5 py-3.5 align-middle text-left font-semibold">Changing Point</th>
                  <th className="px-5 py-3.5 align-middle text-left font-semibold">Pending Stage</th>
                  <th className="px-5 py-3.5 align-middle text-left font-semibold">Submitted</th>
                  <th className="px-5 py-3.5 align-middle text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {requests.map((req) => {
                  const activeStage = req.approvalStages.find(
                    (s) => s.stageNumber === req.currentStage
                  );
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-mono font-semibold text-navy-900 whitespace-nowrap">
                        {req.changeNo || (
                          <span className="font-sans text-xs font-medium text-slate-500">
                            {formatChangeNoDisplay(req.status, req.changeNo)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                        {req.requesterName || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                        {req.requesterDepartmentName}
                      </td>
                      <td className="px-5 py-3.5 text-slate-700 max-w-xs truncate">
                        {req.changingPoint || '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="space-y-1">
                          <RequestStatusBadge
                            status={req.status}
                            currentStage={req.currentStage}
                            approvalStages={req.approvalStages}
                          />
                          {activeStage && (
                            <div className="text-xs text-slate-600">{activeStage.stageName}</div>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {req.submittedAt ? new Date(req.submittedAt).toLocaleString() : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <Link
                          to={`/requests/${req.id}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold shadow-sm transition-colors"
                        >
                          Open &amp; Decide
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
      </div>
    </div>
  );
};
