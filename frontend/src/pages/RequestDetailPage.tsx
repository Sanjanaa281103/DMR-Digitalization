import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Clock,
  History,
  FileText,
  Edit3,
  AlertCircle,
  MinusCircle,
  Download,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  X
} from 'lucide-react';
import { ChangePointTable } from '../components/ChangePointTable';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmployeeApproverCombobox } from '../components/EmployeeApproverCombobox';
import { SpecificationChangeFields } from '../components/SpecificationChangeFields';
import { RequestStatusBadge, StageStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, downloadRequestPdf } from '../services/apiClient';
import { AuditEvent, ChangePointRow, ChangeRequest, DirectoryEmployeeOption } from '../types';
import {
  canApproverEditRequest,
  isRequestDetailsFrozen,
  RequestEditableFields,
  validateRequestFields
} from '../utils/requestValidation';
import { formatDesignationDisplay } from '../utils/designationDisplay';

type DetailTab = 'details' | 'timeline' | 'audit';

function getRequestTypeBadge(type: string | null | undefined): {
  pillClasses: string;
  dotClasses: string;
} {
  if (type === 'Change') {
    return {
      pillClasses: 'bg-blue-50 text-[#0f4c81] border-blue-200/90',
      dotClasses: 'bg-[#185fa8]'
    };
  }
  if (type === 'Disuse') {
    return {
      pillClasses: 'bg-amber-50 text-amber-800 border-amber-200/90',
      dotClasses: 'bg-amber-600'
    };
  }
  return {
    pillClasses: 'bg-slate-100 text-slate-600 border-slate-200',
    dotClasses: 'bg-slate-400'
  };
}

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { currentUser, canCreateRequest } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const justSubmitted = Boolean((location.state as { justSubmitted?: boolean } | null)?.justSubmitted);

  const [request, setRequest] = useState<ChangeRequest | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [activeTab, setActiveTab] = useState<DetailTab>('details');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Approval action state
  const [comments, setComments] = useState('');
  const [employees, setEmployees] = useState<DirectoryEmployeeOption[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [nextApproverCode, setNextApproverCode] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<'approve' | 'reject' | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const commentsRef = useRef<HTMLTextAreaElement>(null);

  const handleBack = () => {
    const historyIdx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof historyIdx === 'number' && historyIdx > 0) {
      navigate(-1);
    } else {
      navigate('/dashboard');
    }
  };

  // Stage 1 / Stage 2 approver inline edit state
  const [isEditing, setIsEditing] = useState(false);
  const [editFields, setEditFields] = useState<RequestEditableFields>({
    requestType: '',
    locationDivision: '',
    line: '',
    operation: '',
    purpose: '',
    changingPoint: ''
  });
  const [editRows, setEditRows] = useState<ChangePointRow[]>([]);
  const [editFieldErrors, setEditFieldErrors] = useState<Record<string, string>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadAll = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [reqRes, auditRes] = await Promise.all([
        apiFetch<{ request: ChangeRequest }>(`/requests/${id}`),
        apiFetch<{ events: AuditEvent[] }>(`/audit-events?requestId=${encodeURIComponent(id)}`)
      ]);
      setRequest(reqRes.request);
      setAuditEvents(auditRes.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load request details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeStage = request?.approvalStages.find(
    (s) => s.stageNumber === request.currentStage && s.status === 'PENDING'
  );
  const nextApprovalStage = activeStage
    ? request?.approvalStages.find((s) => s.stageNumber === activeStage.stageNumber + 1)
    : undefined;
  const activeStageEligibleIds = activeStage
    ? activeStage.assignedApproverIds && activeStage.assignedApproverIds.length > 0
      ? activeStage.assignedApproverIds
      : activeStage.assignedApproverId
      ? [activeStage.assignedApproverId]
      : []
    : [];
  const hasCurrentUserApprovedStage = Boolean(
    currentUser?.id &&
      activeStage?.approvalPolicy === 'ALL_REQUIRED' &&
      activeStage.stageApprovals?.some((a) => a.actorId === currentUser.id)
  );
  const canCurrentUserAct =
    request?.status === 'IN_APPROVAL' &&
    Boolean(activeStage) &&
    Boolean(currentUser?.id && activeStageEligibleIds.includes(currentUser.id)) &&
    !hasCurrentUserApprovedStage;

  const requiresNextApproverSelection = Boolean(
    canCurrentUserAct && activeStage && activeStage.stageNumber < 5
  );

  useEffect(() => {
    if (!requiresNextApproverSelection) return;
    let active = true;
    setLoadingEmployees(true);
    apiFetch<{ adapter: string; employees: DirectoryEmployeeOption[] }>('/employees')
      .then((res) => {
        if (active) setEmployees(res.employees);
      })
      .catch(() => {
        // Non-fatal; user will see empty dropdown notice if unavailable
      })
      .finally(() => {
        if (active) setLoadingEmployees(false);
      });
    return () => {
      active = false;
    };
  }, [requiresNextApproverSelection, request?.id, nextApprovalStage?.stageNumber]);

  const preselectedNextCode =
    nextApprovalStage?.assignedApprovers && nextApprovalStage.assignedApprovers.length === 1
      ? nextApprovalStage.assignedApprovers[0].employeeCode
      : '';

  useEffect(() => {
    setNextApproverCode(preselectedNextCode);
  }, [request?.id, activeStage?.stageNumber, preselectedNextCode]);

  const selectedNextApprover = employees.find((e) => e.employeeCode === nextApproverCode);
  const selectedNextApproverLabel = selectedNextApprover
    ? `${selectedNextApprover.displayName} (${selectedNextApprover.employeeCode})`
    : nextApproverCode;

  const isFrozen = request ? isRequestDetailsFrozen(request) : false;
  const canApproverEdit = canApproverEditRequest(currentUser, request);

  const handleStartEdit = () => {
    if (!request || !canApproverEdit) return;
    setEditFields({
      requestType: request.requestType ?? '',
      locationDivision: request.locationDivision ?? '',
      line: request.line ?? '',
      operation: request.operation ?? '',
      purpose: request.purpose ?? '',
      changingPoint: request.changingPoint ?? ''
    });
    setEditRows(
      request.items.map((item) => ({
        id: item.id,
        slNo: item.slNo,
        gpsPartNumber: item.gpsPartNumber,
        itemDescriptionSpec: item.itemDescriptionSpec,
        presentValue: item.presentValue,
        proposedValue: item.proposedValue,
        remarks: item.remarks ?? ''
      }))
    );
    setEditFieldErrors({});
    setEditError(null);
    setEditSuccess(null);
    setActiveTab('details');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditFieldErrors({});
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!request || savingEdit) return;
    setEditError(null);
    const clientErrors = validateRequestFields(editFields, editRows);
    if (Object.keys(clientErrors).length > 0) {
      setEditFieldErrors(clientErrors);
      setEditError('Please fix the highlighted mandatory and validation errors before saving.');
      return;
    }

    setSavingEdit(true);
    setEditFieldErrors({});
    try {
      await apiFetch<{ request: ChangeRequest }>(`/requests/${request.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          requestType: editFields.requestType,
          locationDivision: editFields.locationDivision,
          line: editFields.line,
          operation: editFields.operation,
          purpose: editFields.purpose,
          purposeOtherDetail:
            editFields.purpose === 'Other' ? request.purposeOtherDetail ?? null : null,
          changingPoint: editFields.changingPoint,
          items: editRows.map((r) => ({
            gpsPartNumber: r.gpsPartNumber,
            itemDescriptionSpec: r.itemDescriptionSpec,
            presentValue: r.presentValue,
            proposedValue: r.proposedValue,
            remarks: r.remarks || null
          }))
        })
      });
      setIsEditing(false);
      setEditSuccess('Request details updated and recorded in audit history.');
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setEditFieldErrors(err.fieldErrors);
      }
      setEditError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenDecision = (mode: 'approve' | 'reject') => {
    setActionError(null);
    if (mode === 'approve' && activeStage && activeStage.stageNumber < 5 && !nextApproverCode.trim()) {
      setActionError('Please select the next-stage approver before approving.');
      document.getElementById('next-approver-combobox')?.focus();
      return;
    }
    if (mode === 'reject' && !comments.trim()) {
      setActionError('Rejection comments are mandatory.');
      commentsRef.current?.focus();
      return;
    }
    setPendingDecision(mode);
  };

  const handleConfirmDecision = async () => {
    if (!request || !pendingDecision || !activeStage) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const endpoint =
        pendingDecision === 'approve'
          ? `/requests/${request.id}/approve`
          : `/requests/${request.id}/reject`;
      const bodyPayload: {
        expectedStage: number;
        comments?: string;
        nextApproverEmployeeCode?: string;
      } = {
        expectedStage: activeStage.stageNumber,
        comments: comments.trim() || undefined
      };
      if (pendingDecision === 'approve' && activeStage.stageNumber < 5 && nextApproverCode.trim()) {
        bodyPayload.nextApproverEmployeeCode = nextApproverCode.trim();
      }
      await apiFetch<{ request: ChangeRequest }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(bodyPayload)
      });
      setComments('');
      setPendingDecision(null);
      await loadAll();
    } catch (err) {
      setPendingDecision(null);
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!request || downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      await downloadRequestPdf(request.id, request.changeNo);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to download request PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-navy-200/80 rounded-xl p-10 text-center shadow-[0_4px_16px_-4px_rgba(10,22,45,0.08)]">
        <div className="w-6 h-6 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto mb-2.5" />
        <p className="text-sm font-medium text-slate-600">Loading request details...</p>
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={handleBack}
          className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-navy-900 hover:bg-slate-50 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error || 'Request not found'}
          </span>
          {error && (
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100/60 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  const typeBadge = getRequestTypeBadge(request.requestType);
  const tabs: Array<{ key: DetailTab; label: string; count?: number; icon: React.ElementType }> = [
    { key: 'details', label: 'Request Details', icon: FileText },
    { key: 'timeline', label: 'Approval Timeline', icon: Clock },
    { key: 'audit', label: 'Audit History', count: auditEvents.length, icon: History }
  ];

  return (
    <div className="space-y-4">
      {/* Compact Navigation, Tabs & Action Toolbar */}
      <div className="bg-gradient-to-r from-[#eef5fe] via-[#f7faff] to-white rounded-xl border border-blue-200/90 shadow-[0_3px_12px_-4px_rgba(10,35,75,0.1)] overflow-hidden">
        <div
          className="h-[3px] w-full bg-gradient-to-r from-[#0a234b] via-[#185fa8] to-[#0d9488]"
          aria-hidden="true"
        />
        <div className="px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={handleBack}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-white border border-blue-200 text-[#0f4c81] hover:bg-blue-50 hover:border-blue-300 text-xs font-semibold shadow-sm transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>

            <div className="h-5 w-px bg-blue-200/80 hidden sm:block shrink-0" aria-hidden="true" />

            <div
              role="tablist"
              aria-label="Request views"
              className="flex flex-wrap sm:grid sm:grid-cols-3 sm:flex-1 sm:max-w-[560px] items-center gap-1 p-[3px] rounded-lg bg-white/90 border border-blue-200/80 shadow-sm"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.key)}
                    className={`h-[30px] inline-flex items-center justify-center gap-1.5 px-3 rounded-md text-xs sm:text-[13px] font-semibold border whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#eef5fe] text-[#0f4c81] border-blue-200/90 shadow-sm'
                        : 'bg-transparent text-slate-600 border-transparent hover:text-[#0f4c81] hover:bg-blue-50/50'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        active ? 'text-[#185fa8]' : 'text-slate-400'
                      }`}
                    />
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && (
                      <span
                        className={`inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full text-[11px] font-bold tabular-nums ${
                          active
                            ? 'bg-[#185fa8]/15 text-[#0f4c81]'
                            : 'bg-slate-100 text-slate-600 border border-slate-200/70'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canCreateRequest &&
              (request.status === 'DRAFT' || request.status === 'RETURNED_FOR_CORRECTION') &&
              request.requesterId === currentUser?.id && (
                <Link
                  to={`/requests/${request.id}/edit`}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-[#0f4c81] text-xs font-semibold shadow-sm transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Draft
                </Link>
              )}
            {canApproverEdit && !isEditing && (
              <button
                type="button"
                onClick={handleStartEdit}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-[#0f4c81] text-xs font-semibold shadow-sm transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
            {isEditing && (
              <>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={savingEdit}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-sm transition-colors disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={savingEdit}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#0d9488] hover:bg-[#0f766e] text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingEdit ? 'Saving...' : 'Save'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35)] hover:shadow transition-all duration-150 disabled:opacity-50"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {downloadingPdf ? 'Generating PDF...' : 'Download PDF'}
            </button>
          </div>
        </div>
      </div>

      {pdfError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {pdfError}
          </span>
          <button
            type="button"
            onClick={() => setPdfError(null)}
            className="text-xs font-semibold underline hover:text-red-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {editSuccess && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 shadow-sm">
          <span>{editSuccess}</span>
          <button
            type="button"
            onClick={() => setEditSuccess(null)}
            className="text-xs font-semibold underline hover:text-emerald-950"
          >
            Dismiss
          </button>
        </div>
      )}

      {editError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-sm"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{editError}</span>
        </div>
      )}

      {justSubmitted && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-900 shadow-sm"
        >
          Request submitted successfully.
        </div>
      )}

      {/* Tab 1: Request Details */}
      {activeTab === 'details' && (
        <div className="space-y-4">
          <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
            <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" aria-hidden="true" />
                </div>
                <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">
                  1. Specification Change Information
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isFrozen && (
                  <span
                    title="Request details are read-only after Department HOD approval"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 border border-white/30 text-xs font-semibold text-white"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    Read-only
                  </span>
                )}
                <div className="bg-white/95 rounded-lg px-2.5 py-1 border border-white/40 shadow-sm">
                  <RequestStatusBadge
                    status={request.status}
                    currentStage={request.currentStage}
                    approvalStages={request.approvalStages}
                  />
                </div>
              </div>
            </div>

            {isEditing ? (
              <SpecificationChangeFields
                values={editFields}
                onChange={(patch) => setEditFields((prev) => ({ ...prev, ...patch }))}
                fieldErrors={editFieldErrors}
                changeNo={request.changeNo}
                showChangeNoCard
              />
            ) : (
              <div className="p-4 sm:p-5 space-y-4 bg-white">
              {/* Type & Change Number */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                <div className="md:col-span-4 rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 flex flex-col justify-between shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5">
                    1. Type
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 flex items-center">
                    {request.requestType ? (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${typeBadge.pillClasses}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${typeBadge.dotClasses}`}
                          aria-hidden="true"
                        />
                        {request.requestType}
                      </span>
                    ) : (
                      <span className="text-sm font-medium text-slate-800">—</span>
                    )}
                  </div>
                </div>

                <div className="md:col-span-8 rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 flex flex-col justify-between shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5">
                    Change Number
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50/90 px-3 flex items-center">
                    {request.changeNo ? (
                      <span className="font-mono text-sm font-bold text-navy-900">
                        {request.changeNo}
                      </span>
                    ) : (
                      <span className="text-xs sm:text-sm font-medium text-slate-500">
                        Auto-generated after GPS TL/GL approval
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Requester & Submission Summary Row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5">
                    Requester
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex flex-col justify-center break-words">
                    <span>
                      {request.requesterName || '—'}
                      {request.requesterEmployeeCode ? ` (${request.requesterEmployeeCode})` : ''}
                    </span>
                    {(request.requesterRoleTitleDisplay || request.requesterRoleTitle) && (
                      <span className="text-[11px] font-normal text-slate-500">
                        {request.requesterRoleTitleDisplay ||
                          formatDesignationDisplay(request.requesterRoleTitle)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5">
                    Department
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex items-center break-words">
                    {request.requesterDepartmentName || '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5">
                    Submitted Date
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex items-center tabular-nums">
                    {request.submittedAt ? new Date(request.submittedAt).toLocaleString() : 'Draft (Not submitted)'}
                  </div>
                </div>
              </div>

              {/* 2. Content (Division, Line, Operation) */}
              <div
                role="group"
                aria-labelledby="detail-content-heading"
                className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
              >
                <div className="px-4 py-2.5 bg-[#edf4fb] border-b border-blue-200/70">
                  <span
                    id="detail-content-heading"
                    className="block text-xs font-bold uppercase tracking-[0.06em] text-[#0f2b5c]"
                  >
                    2. Content
                  </span>
                </div>

                <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5">
                      Division
                    </span>
                    <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex items-center break-words">
                      {request.locationDivision || '—'}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5">
                      Line
                    </span>
                    <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex items-center break-words">
                      {request.line || '—'}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5">
                      Operation
                    </span>
                    <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex items-center break-words">
                      {request.operation || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Purpose and 4. Changing Point (stacked full-width, compact height) */}
              <div className="space-y-3.5">
                <div className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5">
                    3. Purpose
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 flex items-center break-words">
                    {request.purpose || '—'}
                    {request.purpose === 'Other' && request.purposeOtherDetail
                      ? ` — ${request.purposeOtherDetail}`
                      : ''}
                  </div>
                </div>

                <div className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                  <span className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5">
                    4. Changing Point
                  </span>
                  <div className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-navy-900 flex items-center break-words">
                    {request.changingPoint || '—'}
                  </div>
                </div>
              </div>
              </div>
            )}
          </section>

          {/* 2. Change Point Information */}
          {isEditing ? (
            <>
              <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
                <ChangePointTable
                  embedded
                  rows={editRows}
                  onChange={setEditRows}
                  fieldErrors={editFieldErrors}
                />
              </section>

              <div className="flex flex-wrap items-center justify-end gap-2.5 bg-gradient-to-r from-white to-[#f4f8fe] px-5 py-3.5 rounded-xl border border-blue-200/90 shadow-[0_3px_12px_-4px_rgba(10,35,75,0.08)]">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={savingEdit}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 shadow-sm transition-colors disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={savingEdit}
                  className="h-9 inline-flex items-center gap-1.5 px-5 rounded-lg bg-[#0d9488] hover:bg-[#0f766e] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingEdit ? 'Saving...' : 'Save'}
                </button>
              </div>
            </>
          ) : (
            <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
              <ChangePointTable
                embedded
                readOnly
                rows={request.items.map((item) => ({
                  id: item.id,
                  slNo: item.slNo,
                  gpsPartNumber: item.gpsPartNumber,
                  itemDescriptionSpec: item.itemDescriptionSpec,
                  presentValue: item.presentValue,
                  proposedValue: item.proposedValue,
                  remarks: item.remarks ?? ''
                }))}
                onChange={() => undefined}
              />
            </section>
          )}
        </div>
      )}

      {/* Tab 2: 5-Stage Sequential Approval Timeline */}
      {activeTab === 'timeline' && (
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">
                Sequential Approval Timeline (Stages 1–5)
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="bg-white/95 rounded-lg px-2.5 py-1 border border-white/40 shadow-sm">
                <RequestStatusBadge
                  status={request.status}
                  currentStage={request.currentStage}
                  approvalStages={request.approvalStages}
                />
              </div>
              <span className="text-xs font-medium text-blue-100">
                {request.submittedAt
                  ? `Submitted: ${new Date(request.submittedAt).toLocaleString()}`
                  : 'Not yet submitted'}
              </span>
            </div>
          </div>

          {request.status === 'FINAL_APPROVED' && (
            <div className="mx-5 mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  <strong>Final Approved:</strong> All 5 sequential approval stages completed.
                </span>
              </span>
              {request.finalApprovedAt && (
                <span className="text-xs font-mono">
                  {new Date(request.finalApprovedAt).toLocaleString()}
                </span>
              )}
            </div>
          )}

          {request.approvalStages.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              This request is still in <strong>Draft</strong> status. Submit the request to initiate
              the sequential approval timeline.
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-3">
              {request.approvalStages.map((stage) => {
                const isCurrent =
                  request.status === 'IN_APPROVAL' &&
                  stage.stageNumber === request.currentStage &&
                  stage.status === 'PENDING';

                const StageIcon =
                  stage.status === 'APPROVED' || stage.status === 'COMPLETED'
                    ? CheckCircle2
                    : stage.status === 'REJECTED'
                    ? XCircle
                    : stage.status === 'SKIPPED'
                    ? MinusCircle
                    : Clock;

                return (
                  <div
                    key={stage.id}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      isCurrent
                        ? 'border-blue-400 bg-blue-50/40 ring-1 ring-blue-200'
                        : stage.status === 'REJECTED'
                        ? 'border-red-300 bg-red-50/35'
                        : stage.status === 'APPROVED'
                        ? 'border-teal-200 bg-teal-50/25'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold shrink-0 ${
                              stage.status === 'APPROVED'
                                ? 'bg-[#0d9488] text-white'
                                : stage.status === 'REJECTED'
                                ? 'bg-red-600 text-white'
                                : isCurrent
                                ? 'bg-[#185fa8] text-white'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {stage.stageNumber}
                          </span>
                          <h4 className="text-sm font-bold text-navy-900 flex items-center gap-1.5">
                            <StageIcon className="w-4 h-4 opacity-75 shrink-0" />
                            {stage.stageName}
                          </h4>
                          <StageStatusBadge status={stage.status} />
                        </div>
                        <p className="text-xs text-slate-600 mt-1.5 ml-8 break-words">
                          Expected Role: <strong>{stage.expectedRoleLabel}</strong> &bull;{' '}
                          {stage.assignedApprovers && stage.assignedApprovers.length > 1 ? (
                            <>
                              Eligible Approvers (
                              {stage.approvalPolicy === 'ALL_REQUIRED' ? 'All Required' : 'Any 1'}):{' '}
                              <span className="font-medium text-slate-800">
                                {stage.assignedApprovers
                                  .map(
                                    (a) =>
                                      `${a.displayName} (${a.employeeCode}${
                                        a.roleTitleDisplay || a.roleTitle
                                          ? ` — ${
                                              a.roleTitleDisplay ||
                                              formatDesignationDisplay(a.roleTitle)
                                            }`
                                          : ''
                                      })`
                                  )
                                  .join(', ')}
                              </span>
                            </>
                          ) : stage.assignedApprovers && stage.assignedApprovers.length === 1 ? (
                            <>
                              Assigned:{' '}
                              <span className="font-medium text-slate-800">
                                {stage.assignedApprovers[0].displayName} (
                                {stage.assignedApprovers[0].employeeCode})
                              </span>
                              {(stage.assignedApprovers[0].roleTitleDisplay ||
                                stage.assignedApprovers[0].roleTitle ||
                                stage.assignedApprovers[0].departmentName) && (
                                <span className="text-slate-500">
                                  {' '}
                                  &bull;{' '}
                                  {[
                                    stage.assignedApprovers[0].roleTitleDisplay ||
                                      formatDesignationDisplay(stage.assignedApprovers[0].roleTitle),
                                    stage.assignedApprovers[0].departmentName
                                  ]
                                    .filter(Boolean)
                                    .join(' • ')}
                                </span>
                              )}{' '}
                              (<span className="font-mono">{stage.assignedApprovers[0].email}</span>)
                            </>
                          ) : (
                            <>
                              Assigned: {stage.assignedApproverName ?? '—'} (
                              <span className="font-mono">{stage.assignedApproverEmail ?? '—'}</span>
                              )
                            </>
                          )}
                        </p>
                      </div>

                      <div className="text-right text-xs text-slate-500 shrink-0">
                        {stage.actedAt ? (
                          <>
                            <div className="font-medium text-slate-700">
                              Acted by: {stage.actedByName ?? '—'}
                              {stage.actedByEmployeeCode
                                ? ` (${stage.actedByEmployeeCode}${
                                    stage.actedByRole ? `, ${stage.actedByRole}` : ''
                                  })`
                                : ''}
                            </div>
                            <div className="tabular-nums">{new Date(stage.actedAt).toLocaleString()}</div>
                          </>
                        ) : (
                          <span>{stage.status === 'SKIPPED' ? 'Halted' : 'Awaiting turn'}</span>
                        )}
                      </div>
                    </div>

                    {stage.stageApprovals &&
                      stage.stageApprovals.length > 0 &&
                      stage.status === 'PENDING' && (
                        <div className="mt-2.5 ml-8 p-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-slate-700 space-y-1">
                          <div className="font-semibold text-navy-900">
                            Recorded Approvals ({stage.stageApprovals.length}/
                            {stage.assignedApproverIds?.length ?? stage.stageApprovals.length}):
                          </div>
                          {stage.stageApprovals.map((entry) => (
                            <div key={entry.actorId}>
                              {entry.actorName} ({entry.actorEmployeeCode}, {entry.actorRole}) &mdash;{' '}
                              {new Date(entry.actedAt).toLocaleString()}
                              {entry.comments ? `: "${entry.comments}"` : ''}
                            </div>
                          ))}
                        </div>
                      )}

                    {stage.comments && (
                      <div className="mt-2.5 ml-8 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 break-words">
                        <strong>Comments:</strong> {stage.comments}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Audit History */}
      {activeTab === 'audit' && (
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <History className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">Audit History</h3>
            </div>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-semibold text-white tabular-nums">
              {auditEvents.length} {auditEvents.length === 1 ? 'Event' : 'Events'}
            </span>
          </div>
          {auditEvents.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No audit events recorded.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] table-fixed divide-y divide-slate-200 text-sm">
                <colgroup>
                  <col className="w-[19%]" />
                  <col className="w-[22%]" />
                  <col className="w-[20%]" />
                  <col className="w-[39%]" />
                </colgroup>
                <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-xs uppercase tracking-wider text-[#0F3554] border-b border-[#D2E4EE]">
                  <tr>
                    <th className="pl-5 pr-3.5 py-3.5 text-left font-bold whitespace-nowrap">
                      Timestamp
                    </th>
                    <th className="px-3.5 py-3.5 text-left font-bold whitespace-nowrap">Actor</th>
                    <th className="px-3.5 py-3.5 text-left font-bold whitespace-nowrap">Action</th>
                    <th className="pl-3.5 pr-5 py-3.5 text-left font-bold whitespace-nowrap">
                      Summary
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 bg-white">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id} className="bg-white hover:bg-slate-50/80 transition-colors">
                      <td className="pl-5 pr-3.5 py-3.5 align-middle text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3.5 py-3.5 align-middle text-xs break-words">
                        <div className="font-semibold text-navy-900">{ev.actorName}</div>
                        <div className="text-slate-500">{ev.actorRole}</div>
                      </td>
                      <td className="px-3.5 py-3.5 align-middle break-words">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#eef5fe] border border-blue-200/80 font-mono text-[11.5px] font-semibold text-[#0f4c81]">
                          {ev.action}
                        </span>
                      </td>
                      <td className="pl-3.5 pr-5 py-3.5 align-middle text-[13px] text-slate-700 break-words">
                        {ev.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Approver Action Panel — positioned at the bottom so approvers review details & items first */}
      {canCurrentUserAct && activeStage && (
        <section
          aria-labelledby="decision-required-heading"
          className="bg-white border border-blue-300 rounded-xl shadow-[0_4px_16px_-4px_rgba(10,35,75,0.1)] overflow-hidden"
        >
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex flex-wrap items-center justify-between gap-2">
            <h3 id="decision-required-heading" className="text-sm sm:text-[15px] font-bold tracking-tight">
              {activeStage.stageNumber === 1
                ? 'Stage 1-User Manager Approval'
                : activeStage.stageNumber === 2
                ? 'Stage 2 — User Department HOD'
                : `Stage ${activeStage.stageNumber} — ${activeStage.stageName}`}
            </h3>
          </div>

          <div className="p-4 sm:p-5 space-y-4 bg-[#f8fbfe]/50">
            {actionError && (
              <div
                role="alert"
                className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            {activeStage.stageNumber < 5 && nextApprovalStage && (
              <div>
                <label
                  htmlFor="next-approver-combobox"
                  className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5"
                >
                  Select Next Approver — Stage {nextApprovalStage.stageNumber} (
                  {nextApprovalStage.stageNumber === 2
                    ? 'User Department HOD'
                    : nextApprovalStage.stageName}
                  ) <span className="text-red-600 font-bold">*</span>
                </label>
                <EmployeeApproverCombobox
                  id="next-approver-combobox"
                  ariaLabel={`Select next approver for Stage ${nextApprovalStage.stageNumber}`}
                  value={nextApproverCode}
                  employees={employees}
                  loadingEmployees={loadingEmployees}
                  disabled={actionLoading || isEditing}
                  hasError={Boolean(actionError && !nextApproverCode.trim())}
                  placeholder="Search employee by name or ID..."
                  onSelect={(code) => {
                    setNextApproverCode(code);
                    if (actionError) setActionError(null);
                  }}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Only the selected employee will be assigned and notified for Stage{' '}
                  {nextApprovalStage.stageNumber}.
                </p>
              </div>
            )}

            <div>
              <label htmlFor="approver-comments" className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5">
                Review Comments{' '}
                <span className="text-slate-500 font-normal normal-case tracking-normal">
                  (Optional for approval, mandatory for rejection)
                </span>
              </label>
              <textarea
                ref={commentsRef}
                id="approver-comments"
                rows={3}
                value={comments}
                onChange={(e) => {
                  setComments(e.target.value);
                  if (actionError) setActionError(null);
                }}
                placeholder="Enter approval remarks or rejection reason..."
                className={`w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus:outline-none focus:ring-2 ${
                  actionError
                    ? 'border-red-500 bg-red-50/40 focus:ring-red-500/20 focus:border-red-600'
                    : 'border-slate-300 bg-white focus:ring-[#185fa8]/20 focus:border-[#185fa8]'
                }`}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              {isEditing ? (
                <span className="text-xs font-medium text-amber-800">
                  Save or cancel your edits above before approving or rejecting this request.
                </span>
              ) : (
                <span />
              )}
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => handleOpenDecision('reject')}
                  disabled={actionLoading || isEditing}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4 shrink-0" />
                  Reject Request
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenDecision('approve')}
                  disabled={actionLoading || isEditing}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#0d9488] hover:bg-[#0f766e] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Approve Stage {activeStage.stageNumber}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Decision Confirmation Modal */}
      <ConfirmModal
        open={Boolean(pendingDecision)}
        title={
          pendingDecision === 'approve'
            ? `Confirm Stage ${activeStage?.stageNumber} Approval`
            : `Confirm Stage ${activeStage?.stageNumber} Rejection`
        }
        description={
          pendingDecision === 'approve'
            ? nextApprovalStage
              ? nextApprovalStage.stageNumber === 5
                ? `Upon confirmation, the request will be forwarded to ${selectedNextApproverLabel} for Stage 5 Final Approval.`
                : `Upon confirmation, the request will be forwarded to ${selectedNextApproverLabel} for Stage ${nextApprovalStage.stageNumber} (${
                    nextApprovalStage.stageNumber === 2
                      ? 'Department HOD'
                      : nextApprovalStage.stageName
                  }) approval.`
              : 'Upon confirmation, final approval will be completed for this request.'
            : `Reject ${request.changeNo || `Request ${request.id}`} at Stage ${activeStage?.stageNumber}? This will stop the approval workflow and notify the requester.`
        }
        confirmLabel={pendingDecision === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
        variant={pendingDecision === 'reject' ? 'danger' : 'primary'}
        loading={actionLoading}
        onConfirm={handleConfirmDecision}
        onCancel={() => setPendingDecision(null)}
      />
    </div>
  );
};
