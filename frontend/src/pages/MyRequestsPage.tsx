import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, FolderKanban, RotateCcw } from 'lucide-react';
import { RequestListTable } from '../components/RequestListTable';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { ChangeRequest } from '../types';

export const MyRequestsPage: React.FC<{ listMode?: 'all' }> = ({ listMode }) => {
  const { canCreateRequest, isGpsUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get('status') || 'ALL';
  const initialStatus = isGpsUser && rawStatus === 'DRAFT' ? 'ALL' : rawStatus;
  const forcedAll = listMode === 'all' || !canCreateRequest;
  const initialScope = forcedAll || searchParams.get('scope') === 'all' ? 'all' : 'mine';

  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [scope, setScope] = useState<'mine' | 'all'>(initialScope);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const paramRaw = searchParams.get('status') || 'ALL';
    const paramStatus = isGpsUser && paramRaw === 'DRAFT' ? 'ALL' : paramRaw;
    const paramScope = forcedAll || searchParams.get('scope') === 'all' ? 'all' : 'mine';
    setStatusFilter(paramStatus);
    setScope(paramScope);
  }, [searchParams, forcedAll, isGpsUser]);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ scope });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<{ requests: ChangeRequest[] }>(`/requests?${params.toString()}`);
      setRequests(res.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load change requests');
    } finally {
      setLoading(false);
    }
  }, [scope, statusFilter, search]);

  useEffect(() => {
    fetchRequests();
  }, [scope, statusFilter]);

  const updateFilters = (nextScope: 'mine' | 'all', nextStatus: string) => {
    const next = new URLSearchParams();
    if (!forcedAll && nextScope === 'all') next.set('scope', 'all');
    if (nextStatus !== 'ALL') next.set('status', nextStatus);
    setSearchParams(next, { replace: true });
  };

  const isRejectedScopedView = statusFilter === 'REJECTED' && scope === 'all';
  const sectionTitle = isRejectedScopedView
    ? 'Rejected Change Requests'
    : scope === 'all'
      ? 'Department & Visible Change Requests'
      : 'My Requests';

  return (
    <div className="space-y-4">
      {/* Compact Search & Filters Bar */}
      <div className="bg-white rounded-xl border border-navy-200/80 px-4 py-3 flex flex-wrap items-center gap-3 shadow-[0_2px_10px_-3px_rgba(10,22,45,0.06)]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchRequests();
          }}
          className="flex-1 min-w-[240px] flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Change No., part number, or changing point..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8] hover:border-slate-400"
            />
          </div>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-[#185fa8] hover:bg-[#0f4c81] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors shrink-0"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => updateFilters(scope, e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs sm:text-sm font-medium text-slate-700 transition-colors focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8] hover:border-slate-400"
          >
            <option value="ALL">All Statuses</option>
            {!isGpsUser && <option value="DRAFT">Draft</option>}
            <option value="IN_APPROVAL">In Approval</option>
            <option value="FINAL_APPROVED">Final Approved</option>
            <option value="REJECTED">Rejected</option>

          </select>

          {(statusFilter !== 'ALL' || search.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                updateFilters(scope, 'ALL');
              }}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-sm"
        >
          {error}
        </div>
      )}

      {/* Requests Table — Styled Uniformly with Dashboard My Recent Requests */}
      <section className="bg-white rounded-xl border border-navy-200/80 shadow-[0_4px_16px_-4px_rgba(10,22,45,0.08)] overflow-hidden">
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0f4c81] text-white flex items-center justify-center shadow-sm">
              <FolderKanban className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="text-[15px] font-bold text-navy-900">{sectionTitle}</h3>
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
            <p className="text-sm text-slate-500">Loading requests...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-2">
            <FolderKanban className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">
              {statusFilter === 'REJECTED'
                ? 'No rejected change requests found.'
                : 'No matching requests found.'}
            </p>
            <p className="text-xs text-slate-500">
              {statusFilter !== 'ALL' || search.trim() !== ''
                ? 'Try clearing your search or switching the status filter above to view other records.'
                : canCreateRequest
                  ? 'Create a new GPS Part Specification Change Request to get started.'
                  : 'No submitted change requests are available in your visibility scope yet.'}
            </p>
          </div>
        ) : (
          <RequestListTable requests={requests} />
        )}
      </section>
    </div>
  );
};
