import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Edit3, Eye, FolderKanban, RotateCcw, Download } from 'lucide-react';
import { formatChangeNoDisplay, RequestStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch, downloadRequestPdf } from '../services/apiClient';
import { ChangeRequest } from '../types';

export const MyRequestsPage: React.FC<{ listMode?: 'all' }> = ({ listMode }) => {
  const { currentUser, canCreateRequest, isGpsUser } = useAuth();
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
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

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

  const handleDownloadRowPdf = async (req: ChangeRequest) => {
    if (downloadingId) return;
    setDownloadingId(req.id);
    setError(null);
    try {
      await downloadRequestPdf(req.id, req.changeNo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download request PDF');
    } finally {
      setDownloadingId(null);
    }
  };

  const isRejectedScopedView = statusFilter === 'REJECTED' && scope === 'all';
  const pageTitle = isRejectedScopedView
    ? 'Rejected Change Requests'
    : scope === 'all'
    ? 'Department & Visible Change Requests'
    : 'My Requests';

  const pageSubtitle = isRejectedScopedView
    ? 'Rejected change requests within your visibility scope. Open any record to inspect stage rejection details.'
    : scope === 'all'
    ? 'Browse all part specification change requests visible within your department or GPS scope.'
    : 'Track saved drafts, active approvals, and completed change requests you created.';

  return (
    <div className="space-y-5">
      <div className="bg-white px-6 py-4 rounded-xl border border-slate-200 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-navy-900 tracking-tight flex items-center gap-2.5">
            <FolderKanban className="w-5 h-5 text-navy-700" />
            {pageTitle}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">{pageSubtitle}</p>
        </div>

        {/* Scope Toggle (only for requesters on /my-requests) */}
        {!forcedAll && canCreateRequest && (
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-semibold"
            role="group"
            aria-label="Request list scope"
          >
            <button
              type="button"
              onClick={() => updateFilters('mine', statusFilter)}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                scope === 'mine'
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              My Requests
            </button>
            <button
              type="button"
              onClick={() => updateFilters('all', statusFilter)}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                scope === 'all'
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              All Visible
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3 shadow-card">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchRequests();
          }}
          className="flex-1 min-w-[240px] flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Change No., part number, changing point..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-4 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors"
          >
            Search
          </button>
        </form>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => updateFilters(scope, e.target.value)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
        >
          <option value="ALL">All Statuses</option>
          {!isGpsUser && <option value="DRAFT">Draft</option>}
          <option value="IN_APPROVAL">In Approval</option>
          <option value="FINAL_APPROVED">Final Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="RETURNED_FOR_CORRECTION">Returned for Correction</option>
          <option value="CANCELLED">Cancelled</option>
        </select>

        {(statusFilter !== 'ALL' || search.trim() !== '') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              updateFilters(scope, 'ALL');
            }}
            className="h-10 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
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
            <p className="text-sm text-slate-500">Loading requests...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FolderKanban className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {statusFilter === 'REJECTED'
                ? 'No rejected change requests found.'
                : 'No matching requests found.'}
            </p>
            <p className="text-xs text-slate-500">
              {statusFilter !== 'ALL'
                ? 'Try switching the status filter or scope above to view other records.'
                : canCreateRequest
                ? 'Create a new GPS Part Specification Change Request to get started.'
                : 'No submitted change requests are available in your visibility scope yet.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-navy-900 text-white text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3 text-left font-semibold">Change No.</th>
                  <th className="px-5 py-3 text-left font-semibold">Type</th>
                  {scope === 'all' && (
                    <>
                      <th className="px-5 py-3 text-left font-semibold">Requester</th>
                      <th className="px-5 py-3 text-left font-semibold">Department</th>
                    </>
                  )}
                  <th className="px-5 py-3 text-left font-semibold">Changing Point</th>
                  <th className="px-5 py-3 text-center font-semibold">Items</th>
                  <th className="px-5 py-3 text-left font-semibold">Status</th>
                  <th className="px-5 py-3 text-left font-semibold">Updated</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {requests.map((req) => (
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
                    {scope === 'all' && (
                      <>
                        <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                          {req.requesterName || '—'}
                        </td>
                        <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                          {req.requesterDepartmentName}
                        </td>
                      </>
                    )}
                    <td className="px-5 py-3.5 text-slate-700 max-w-xs truncate">
                      {req.changingPoint || '—'}
                    </td>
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
                    <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(req.updatedAt).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                      {canCreateRequest &&
                        req.requesterId === currentUser?.id &&
                        (req.status === 'DRAFT' || req.status === 'RETURNED_FOR_CORRECTION') && (
                          <Link
                            to={`/requests/${req.id}/edit`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-navy-700 text-navy-800 hover:bg-navy-50 text-xs font-semibold transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit Draft
                          </Link>
                        )}
                      <button
                        type="button"
                        onClick={() => handleDownloadRowPdf(req)}
                        disabled={downloadingId === req.id}
                        title="Download Request as PDF (DMR1213)"
                        aria-label={`Download PDF for ${req.changeNo || req.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-navy-50 hover:border-navy-400 text-navy-800 text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {downloadingId === req.id ? 'PDF...' : 'PDF'}
                      </button>
                      <Link
                        to={`/requests/${req.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
