import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Clock,
  History,
  Mail,
  FileText,
  Edit3,
  AlertCircle,
  MinusCircle,
  Download
} from 'lucide-react';
import { ChangePointTable } from '../components/ChangePointTable';
import { ConfirmModal } from '../components/ConfirmModal';
import { formatChangeNoDisplay, RequestStatusBadge, StageStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch, downloadRequestPdf } from '../services/apiClient';
import { AuditEvent, ChangeRequest, NotificationLog } from '../types';

type DetailTab = 'details' | 'timeline' | 'audit' | 'notifications';

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { currentUser, canCreateRequest } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const justSubmitted = Boolean((location.state as { justSubmitted?: boolean } | null)?.justSubmitted);

  const [request, setRequest] = useState<ChangeRequest | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [activeTab, setActiveTab] = useState<DetailTab>('details');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Approval action state
  const [comments, setComments] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<'approve' | 'reject' | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [reqRes, auditRes, notifRes] = await Promise.all([
        apiFetch<{ request: ChangeRequest }>(`/requests/${id}`),
        apiFetch<{ events: AuditEvent[] }>(`/audit-events?requestId=${encodeURIComponent(id)}`),
        apiFetch<{ notifications: NotificationLog[] }>(
          `/notifications?requestId=${encodeURIComponent(id)}`
        )
      ]);
      setRequest(reqRes.request);
      setAuditEvents(auditRes.events);
      setNotifications(notifRes.notifications);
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
  const canCurrentUserAct =
    request?.status === 'IN_APPROVAL' &&
    Boolean(activeStage) &&
    activeStage?.assignedApproverId === currentUser?.id;

  const handleOpenDecision = (mode: 'approve' | 'reject') => {
    setActionError(null);
    if (mode === 'reject' && !comments.trim()) {
      setActionError('Rejection comments are mandatory.');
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
      await apiFetch<{ request: ChangeRequest }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          expectedStage: activeStage.stageNumber,
          comments: comments.trim() || undefined
        })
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
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-card">
        <div className="w-7 h-7 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-600">Loading request details...</p>
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-card"
        >
          {error || 'Request not found'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Header Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold font-mono text-navy-900 tracking-tight">
                {formatChangeNoDisplay(request.status, request.changeNo)}
              </h2>
              <RequestStatusBadge
                status={request.status}
                currentStage={request.currentStage}
                approvalStages={request.approvalStages}
              />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Requester: <span className="font-semibold text-slate-700">{request.requesterName}</span>{' '}
              ({request.requesterDepartmentName}) &bull; PIC Email:{' '}
              <span className="font-mono">{request.requesterPicEmail}</span>
              {!request.changeNo && (
                <>
                  {' '}
                  &bull; Reference ID: <span className="font-mono">{request.id}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-navy-700 bg-white hover:bg-navy-50 text-navy-800 text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {downloadingPdf ? 'Generating PDF...' : 'Download PDF'}
          </button>
          {canCreateRequest &&
            (request.status === 'DRAFT' || request.status === 'RETURNED_FOR_CORRECTION') &&
            request.requesterId === currentUser?.id && (
              <Link
                to={`/requests/${request.id}/edit`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold shadow-sm transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                Edit Draft
              </Link>
            )}
        </div>
      </div>

      {pdfError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-card"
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

      {justSubmitted && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 shadow-card">
          <strong>Request Submitted:</strong> A local notification log was recorded for{' '}
          <span className="font-mono">{request.requesterPicEmail}</span> (no real email sent) and
          Stage 1 approval was routed to{' '}
          <strong>{activeStage?.assignedApproverName ?? "Requester's Department Manager"}</strong>.
          The final Change No. will be generated upon Stage 3 (GPS Department TL/GL) approval.
        </div>
      )}

      {/* Approver Action Panel (strictly visible when current user owns active stage) */}
      {canCurrentUserAct && activeStage && (
        <section className="bg-blue-50/70 border-2 border-navy-700 rounded-xl p-5 shadow-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-navy-800 text-white mb-1">
                Approval Decision Required
              </span>
              <h3 className="text-base font-bold text-navy-900">
                Stage {activeStage.stageNumber} — {activeStage.stageName}
              </h3>
              <p className="text-xs text-slate-700 mt-0.5">
                Assigned Role: <strong>{activeStage.expectedRoleLabel}</strong> ({currentUser?.displayName})
              </p>
            </div>
          </div>

          {actionError && (
            <div
              role="alert"
              className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          <div>
            <label htmlFor="approver-comments" className="block text-xs font-semibold text-navy-900 mb-1.5">
              Review Comments{' '}
              <span className="text-slate-500 font-normal">
                (Optional for approval, mandatory for rejection)
              </span>
            </label>
            <textarea
              id="approver-comments"
              rows={2}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Enter approval remarks or rejection reason..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => handleOpenDecision('reject')}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" />
              Reject Request
            </button>
            <button
              type="button"
              onClick={() => handleOpenDecision('approve')}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              Approve Stage {activeStage.stageNumber}
            </button>
          </div>
        </section>
      )}

      {/* Screen Navigation Tabs */}
      <div className="border-b border-slate-200 flex gap-1 overflow-x-auto bg-white rounded-t-xl px-2 pt-2 shadow-card">
        {[
          { key: 'details', label: 'Request Details', icon: FileText },
          { key: 'timeline', label: 'Approval Timeline (5 Stages)', icon: Clock },
          { key: 'audit', label: `Audit History (${auditEvents.length})`, icon: History },
          { key: 'notifications', label: `Notification Logs (${notifications.length})`, icon: Mail }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as DetailTab)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-navy-800 text-navy-900 bg-navy-50/50 rounded-t-lg'
                  : 'border-transparent text-slate-600 hover:text-navy-900 hover:bg-slate-50 rounded-t-lg'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Request Details */}
      {activeTab === 'details' && (
        <div className="space-y-6">
          <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
            <div className="px-6 py-3.5 bg-navy-900 text-white">
              <h3 className="text-sm font-semibold">Specification Change Information</h3>
            </div>
            <dl className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Change No.
                </dt>
                <dd className="mt-1 font-mono font-semibold text-navy-900">
                  {request.changeNo || 'Auto-generated after GPS TL/GL approval'}
                </dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Type
                </dt>
                <dd className="mt-1 font-medium text-slate-800">{request.requestType || '—'}</dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Location / Division
                </dt>
                <dd className="mt-1 font-medium text-slate-800">{request.locationDivision || '—'}</dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Line
                </dt>
                <dd className="mt-1 font-medium text-slate-800">{request.line || '—'}</dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Operation
                </dt>
                <dd className="mt-1 font-medium text-slate-800">{request.operation || '—'}</dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Purpose
                </dt>
                <dd className="mt-1 font-medium text-slate-800">
                  {request.purpose || '—'}
                  {request.purpose === 'Other' && request.purposeOtherDetail
                    ? ` — ${request.purposeOtherDetail}`
                    : ''}
                </dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Changing Point <span className="text-red-600">*</span>
                </dt>
                <dd className="mt-1 font-semibold text-navy-900">{request.changingPoint || '—'}</dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Requester&apos;s Department
                </dt>
                <dd className="mt-1 font-medium text-slate-800">
                  {request.requesterDepartmentName}
                </dd>
              </div>
              <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Requester&apos;s PIC Email ID
                </dt>
                <dd className="mt-1 font-mono text-xs text-slate-800">
                  {request.requesterPicEmail}
                </dd>
              </div>
            </dl>
          </section>

          <section className="bg-white rounded-xl border border-slate-200 shadow-card p-6">
            <ChangePointTable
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
        </div>
      )}

      {/* Tab 2: 5-Stage Sequential Approval Timeline */}
      {activeTab === 'timeline' && (
        <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
          <div className="px-6 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Sequential Approval Timeline (Stages 1–5)</h3>
            <span className="text-xs text-blue-200">
              {request.submittedAt
                ? `Submitted: ${new Date(request.submittedAt).toLocaleString()}`
                : 'Not yet submitted'}
            </span>
          </div>

          {request.status === 'FINAL_APPROVED' && (
            <div className="mx-6 mt-5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>
                  <strong>Final Approved:</strong> All 5 sequential approval stages completed and requester notification logged.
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
            <div className="p-10 text-center text-sm text-slate-500">
              This request is still in <strong>Draft</strong> status. Submit the request to initiate
              the sequential approval timeline.
            </div>
          ) : (
            <div className="p-6 space-y-4">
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
                    className={`rounded-xl border p-4 transition-colors ${
                      isCurrent
                        ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-300'
                        : stage.status === 'REJECTED'
                        ? 'border-red-300 bg-red-50/40'
                        : stage.status === 'APPROVED'
                        ? 'border-emerald-200 bg-emerald-50/20'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${
                              stage.status === 'APPROVED'
                                ? 'bg-emerald-700 text-white'
                                : stage.status === 'REJECTED'
                                ? 'bg-red-700 text-white'
                                : isCurrent
                                ? 'bg-blue-700 text-white'
                                : 'bg-navy-900 text-white'
                            }`}
                          >
                            {stage.stageNumber}
                          </span>
                          <h4 className="text-sm font-bold text-navy-900 flex items-center gap-1.5">
                            <StageIcon className="w-4 h-4 opacity-75" />
                            {stage.stageName}
                          </h4>
                          <StageStatusBadge status={stage.status} />
                        </div>
                        <p className="text-xs text-slate-600 mt-1.5 ml-9">
                          Expected Role: <strong>{stage.expectedRoleLabel}</strong> &bull; Assigned:{' '}
                          {stage.assignedApproverName ?? '—'} (
                          <span className="font-mono">{stage.assignedApproverEmail ?? '—'}</span>)
                        </p>
                      </div>

                      <div className="text-right text-xs text-slate-500">
                        {stage.actedAt ? (
                          <>
                            <div className="font-medium text-slate-700">
                              Acted by: {stage.actedByName ?? '—'}
                            </div>
                            <div>{new Date(stage.actedAt).toLocaleString()}</div>
                          </>
                        ) : (
                          <span>{stage.status === 'SKIPPED' ? 'Halted' : 'Awaiting turn'}</span>
                        )}
                      </div>
                    </div>

                    {stage.comments && (
                      <div className="mt-3 ml-9 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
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
        <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
          <div className="px-6 py-3.5 bg-navy-900 text-white">
            <h3 className="text-sm font-semibold">Chronological Audit History</h3>
          </div>
          {auditEvents.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No audit events recorded.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">Timestamp</th>
                    <th className="px-5 py-3 text-left font-semibold">Actor</th>
                    <th className="px-5 py-3 text-left font-semibold">Action</th>
                    <th className="px-5 py-3 text-left font-semibold">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <div className="font-semibold text-navy-900">{ev.actorName}</div>
                        <div className="text-slate-500">{ev.actorRole}</div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700">{ev.action}</td>
                      <td className="px-5 py-3.5 text-slate-700">{ev.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 4: Notification Logs (Local Development Log) */}
      {activeTab === 'notifications' && (
        <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
          <div className="px-6 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Workflow Notification Logs</h3>
            <span className="text-xs text-blue-200">
              Local Development Mode — Mock notification log only (no real emails sent)
            </span>
          </div>
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No notifications logged for this request yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {notifications.map((n) => (
                <div key={n.id} className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-navy-900">{n.subject}</span>
                    <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      Stage {n.stageNumber} &bull; {n.eventType}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    To: <strong>{n.recipientName}</strong> (&lt;{n.recipientEmail}&gt;) &bull;{' '}
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                  <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                    {n.messageBody}
                  </p>
                </div>
              ))}
            </div>
          )}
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
            ? `Approve ${request.changeNo || `Request ${request.id}`} at Stage ${activeStage?.stageNumber} (${activeStage?.stageName})?`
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
