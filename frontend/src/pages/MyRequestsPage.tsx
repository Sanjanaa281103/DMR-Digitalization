import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Edit3, Eye, FolderKanban } from 'lucide-react';
import { RequestStatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../services/apiClient';
import { ChangeRequest } from '../types';

export const MyRequestsPage: React.FC = () => {
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMine = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ scope: 'mine' });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<{ requests: ChangeRequest[] }>(`/requests?${params.toString()}`);
      setRequests(res.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load your requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMine();
  }, [statusFilter]);

  return (
    <div className="space-y-5">
      <div className="bg-white px-5 py-4 rounded-lg border border-slate-200 shadow-sm">
        <h2 className="text-xl font-bold text-navy-900 tracking-tight flex items-center gap-2">
          <FolderKanban className="w-5 h-5 text-navy-700" />
          My Requests
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Track saved drafts, active approvals, and completed change requests you created.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-wrap items-center gap-3 shadow-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchMine();
          }}
          className="flex-1 min-w-[240px] flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Change No., part number, changing point..."
              className="w-full pl-9 pr-3 py-2 rounded border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold"
          >
            Search
          </button>
        </form>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
        >
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="IN_APPROVAL">In Approval</option>
          <option value="FINAL_APPROVED">Final Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="RETURNED_FOR_CORRECTION">Returned for Correction</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {error && (
        <div className="p-3 rounded bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading your requests...</div>
        ) : requests.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching requests found for your account.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-navy-900 text-white text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Change No.</th>
                  <th className="px-4 py-3 text-left font-semibold">Type</th>
                  <th className="px-4 py-3 text-left font-semibold">Changing Point</th>
                  <th className="px-4 py-3 text-left font-semibold">Items</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-left font-semibold">Updated</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {requests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                      {req.changeNo || (
                        <span className="font-sans text-xs font-medium text-slate-500">
                          Auto-generated upon submission
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{req.requestType || '—'}</td>
                    <td className="px-4 py-3 text-slate-700">{req.changingPoint || '—'}</td>
                    <td className="px-4 py-3 text-slate-700">{req.items.length}</td>
                    <td className="px-4 py-3">
                      <RequestStatusBadge status={req.status} currentStage={req.currentStage} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(req.updatedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      {(req.status === 'DRAFT' || req.status === 'RETURNED_FOR_CORRECTION') && (
                        <Link
                          to={`/requests/${req.id}/edit`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-navy-700 text-navy-800 hover:bg-navy-50 text-xs font-semibold"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit Draft
                        </Link>
                      )}
                      <Link
                        to={`/requests/${req.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-navy-800 hover:bg-navy-700 text-white text-xs font-semibold"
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
