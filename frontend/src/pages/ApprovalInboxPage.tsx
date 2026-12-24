import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Inbox, CheckCircle, RotateCcw } from 'lucide-react';
import { ApprovalQueueTable } from '../components/ApprovalQueueTable';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { ChangeRequest } from '../types';
import { formatDesignationDisplay } from '../utils/designationDisplay';

export const ApprovalInboxPage: React.FC = () => {
  const { currentUser } = useAuth();
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ requests: ChangeRequest[] }>('/requests?scope=inbox');
      setRequests(res.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approval inbox');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  return (
    <div className="space-y-4">
      <div className="bg-gradient-to-r from-[#eef5fe] via-[#f7faff] to-white rounded-xl border border-blue-200/90 shadow-[0_3px_12px_-4px_rgba(10,35,75,0.1)] overflow-hidden">
        <div
          className="h-[3px] w-full bg-gradient-to-r from-[#0a234b] via-[#185fa8] to-[#0d9488]"
          aria-hidden="true"
        />
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#0b254d] to-[#185fa8] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Inbox className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-[#0b1f44] tracking-tight">
                Approval Inbox
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5 truncate">
                Requests awaiting your decision as{' '}
                <span className="font-semibold text-navy-900">{currentUser?.displayName}</span>
                {currentUser?.roleTitle
                  ? ` (${currentUser.roleTitleDisplay || formatDesignationDisplay(currentUser.roleTitle)})`
                  : ''}
                .
              </p>
            </div>
          </div>
          {!loading && (
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                requests.length > 0
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'bg-white text-navy-900 border border-blue-200'
              }`}
            >
              {requests.length} Pending
            </span>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={loadInbox}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100/60 transition-colors shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      <section className="bg-white rounded-xl border border-navy-200/80 shadow-[0_4px_16px_-4px_rgba(10,22,45,0.08)] overflow-hidden">
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0f4c81] text-white flex items-center justify-center shadow-sm">
              <Inbox className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="text-[15px] font-bold text-navy-900">Pending Approval Requests</h3>
            {!loading && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#e8eff8] text-xs font-bold text-navy-900 border border-navy-200/70 tabular-nums">
                {requests.length}
              </span>
            )}
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-6 h-6 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto" />
            <p className="text-sm text-slate-500">Checking pending approvals...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-2">
            <CheckCircle className="w-9 h-9 text-emerald-600 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-800">Your Approval Inbox is clear.</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              You only receive items here when the preceding sequential stage has been approved and
              the request reaches your assigned stage.
            </p>
          </div>
        ) : (
          <ApprovalQueueTable requests={requests} />
        )}
      </section>
    </div>
  );
};
