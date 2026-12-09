import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, ArrowRight, CheckCircle } from 'lucide-react';
import { RequestStatusBadge } from '../components/StatusBadge';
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
      <div className="bg-white px-5 py-4 rounded-lg border border-slate-200 shadow-sm">
        <h2 className="text-xl font-bold text-navy-900 tracking-tight flex items-center gap-2">
          <Inbox className="w-5 h-5 text-navy-700" />
          Approval Inbox
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Requests currently awaiting your decision as{' '}
          <span className="font-semibold text-navy-900">{currentUser?.displayName}</span> ({currentUser?.roleTitle}).
        </p>
      </div>

      {error && (
        <div className="p-3 rounded bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Checking pending approvals...
          </div>
        ) : requests.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-medium text-slate-700">Your Approval Inbox is clear.</p>
            <p className="text-xs text-slate-500">
              You only receive items here when the preceding sequential stage has been approved.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Change No.</th>
                  <th className="px-4 py-3 text-left font-semibold">Requester</th>
                  <th className="px-4 py-3 text-left font-semibold">Department</th>
                  <th className="px-4 py-3 text-left font-semibold">Changing Point</th>
                  <th className="px-4 py-3 text-left font-semibold">Pending Stage</th>
                  <th className="px-4 py-3 text-left font-semibold">Submitted</th>
                  <th className="px-4 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {requests.map((req) => {
                  const activeStage = req.approvalStages.find(
                    (s) => s.stageNumber === req.currentStage
                  );
                  return (
                    <tr key={req.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                        {req.changeNo || 'Pending Submission'}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{req.requesterName || '—'}</td>
                      <td className="px-4 py-3 text-slate-700">{req.requesterDepartmentName}</td>
                      <td className="px-4 py-3 text-slate-700">{req.changingPoint || '—'}</td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <RequestStatusBadge status={req.status} currentStage={req.currentStage} />
                          {activeStage && (
                            <div className="text-xs text-slate-600">{activeStage.stageName}</div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {req.submittedAt ? new Date(req.submittedAt).toLocaleString() : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/requests/${req.id}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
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
