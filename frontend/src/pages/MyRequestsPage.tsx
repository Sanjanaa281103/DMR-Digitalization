import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, Search, FolderKanban, RotateCcw, X } from 'lucide-react';
import { RequestListTable } from '../components/RequestListTable';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { ChangeRequest } from '../types';
import { validateDateRangeInputs } from '../utils/requestValidation';

export const MyRequestsPage: React.FC<{ listMode?: 'all' }> = ({ listMode }) => {
  const { canCreateRequest, isGpsUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get('status') || 'ALL';
  const initialStatus = isGpsUser && rawStatus === 'DRAFT' ? 'ALL' : rawStatus;
  const forcedAll = listMode === 'all' || !canCreateRequest;
  const initialScope = forcedAll || searchParams.get('scope') === 'all' ? 'all' : 'mine';
  const initialFromDate = searchParams.get('fromDate') || '';
  const initialToDate = searchParams.get('toDate') || '';

  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [scope, setScope] = useState<'mine' | 'all'>(initialScope);
  const [fromDateInput, setFromDateInput] = useState(initialFromDate);
  const [toDateInput, setToDateInput] = useState(initialToDate);
  const [appliedFromDate, setAppliedFromDate] = useState(initialFromDate);
  const [appliedToDate, setAppliedToDate] = useState(initialToDate);
  const [dateError, setDateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const paramRaw = searchParams.get('status') || 'ALL';
    const paramStatus = isGpsUser && paramRaw === 'DRAFT' ? 'ALL' : paramRaw;
    const paramScope = forcedAll || searchParams.get('scope') === 'all' ? 'all' : 'mine';
    const paramFrom = searchParams.get('fromDate') || '';
    const paramTo = searchParams.get('toDate') || '';
    setStatusFilter(paramStatus);
    setScope(paramScope);
    setFromDateInput(paramFrom);
    setToDateInput(paramTo);
    setAppliedFromDate(paramFrom);
    setAppliedToDate(paramTo);
  }, [searchParams, forcedAll, isGpsUser]);

  const fetchRequests = useCallback(async () => {
    const rangeErr = validateDateRangeInputs(appliedFromDate, appliedToDate);
    if (rangeErr) {
      setDateError(rangeErr);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ scope });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (appliedSearch.trim()) params.set('search', appliedSearch.trim());
      if (appliedFromDate) params.set('fromDate', appliedFromDate);
      if (appliedToDate) params.set('toDate', appliedToDate);
      if (appliedFromDate || appliedToDate) {
        params.set('tzOffset', String(new Date().getTimezoneOffset()));
      }
      const res = await apiFetch<{ requests: ChangeRequest[] }>(`/requests?${params.toString()}`);
      setRequests(res.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load change requests');
    } finally {
      setLoading(false);
    }
  }, [scope, statusFilter, appliedSearch, appliedFromDate, appliedToDate]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const updateFilters = (
    nextScope: 'mine' | 'all',
    nextStatus: string,
    nextFrom = appliedFromDate,
    nextTo = appliedToDate
  ) => {
    const next = new URLSearchParams();
    if (!forcedAll && nextScope === 'all') next.set('scope', 'all');
    if (nextStatus !== 'ALL') next.set('status', nextStatus);
    if (nextFrom) next.set('fromDate', nextFrom);
    if (nextTo) next.set('toDate', nextTo);
    setSearchParams(next, { replace: true });
  };

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    const rangeErr = validateDateRangeInputs(fromDateInput, toDateInput);
    if (rangeErr) {
      setDateError(rangeErr);
      return;
    }
    setDateError(null);
    setAppliedSearch(search);
    setAppliedFromDate(fromDateInput);
    setAppliedToDate(toDateInput);
    updateFilters(scope, statusFilter, fromDateInput, toDateInput);
  };

  const handleResetFilters = () => {
    setDateError(null);
    setSearch('');
    setAppliedSearch('');
    setFromDateInput('');
    setToDateInput('');
    setAppliedFromDate('');
    setAppliedToDate('');
    updateFilters(scope, 'ALL', '', '');
  };

  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    search.trim() !== '' ||
    appliedSearch.trim() !== '' ||
    fromDateInput !== '' ||
    toDateInput !== '' ||
    appliedFromDate !== '' ||
    appliedToDate !== '';

  const isRejectedScopedView = statusFilter === 'REJECTED' && scope === 'all';
  const sectionTitle = isRejectedScopedView
    ? 'Rejected Change Requests'
    : scope === 'all'
      ? 'Department & Visible Change Requests'
      : 'My Requests';

  return (
    <div className="space-y-4">
      {/* Compact Search & Filters Bar */}
      <div className="bg-white rounded-xl border border-navy-200/80 px-4 py-3 shadow-[0_2px_10px_-3px_rgba(10,22,45,0.06)] space-y-2.5">
        <form onSubmit={handleApplyFilters} className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search requests"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Change No., part number, or changing point..."
              className="w-full h-9 pl-9 pr-8 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-[#185fa8]/20 focus:border-[#185fa8] hover:border-slate-400"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  if (appliedSearch) {
                    setAppliedSearch('');
                  }
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 rounded transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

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
            className="h-9 px-4 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs sm:text-sm font-semibold shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35)] hover:shadow transition-all duration-150 shrink-0"
          >
            Apply
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </form>

        {dateError && (
          <div role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-700">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{dateError}</span>
          </div>
        )}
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
            onClick={fetchRequests}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100/60 transition-colors shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry
          </button>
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
          <div className="flex flex-wrap items-center gap-2">
            {(appliedFromDate || appliedToDate) && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#0f4c81] tabular-nums">
                Period: {appliedFromDate || 'Start'} &ndash; {appliedToDate || 'Present'}
              </span>
            )}
            {(fromDateInput !== appliedFromDate || toDateInput !== appliedToDate) && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                Click Apply to filter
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
              {hasActiveFilters
                ? 'Try clearing your search, status, or date filters above to view other records.'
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
