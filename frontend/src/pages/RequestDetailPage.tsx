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
  AlertCircle
} from 'lucide-react';
import { ChangePointTable } from '../components/ChangePointTable';
import { ConfirmModal } from '../components/ConfirmModal';
import { RequestStatusBadge, StageStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { AuditEvent, ChangeRequest, NotificationLog } from '../types';

type DetailTab = 'details' | 'timeline' | 'audit' | 'notifications';

export const RequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { currentUser } = useAuth();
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

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
        Loading request details...
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-slate-300 text-sm"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div className="p-4 rounded bg-red-50 border border-red-200 text-sm text-red-800">
          {error || 'Request not found'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold font-mono text-navy-900">
                {request.changeNo || 'Pending Submission'}
              </h2>
              <RequestStatusBadge status={request.status} currentStage={request.currentStage} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Requester: {request.requesterName} ({request.requesterDepartmentName}) &bull; PIC Email:{' '}
              {request.requesterPicEmail}
              {!request.changeNo && (
                <>
                  {' '}
                  &bull; Reference ID: <span className="font-mono">{request.id}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {request.status === 'DRAFT' && request.requesterId === currentUser?.id && (
          <Link
            to={`/requests/${request.id}/edit`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold"
          >
            <Edit3 className="w-4 h-4" />
            Edit Draft
          </Link>
        )}
      </div>

      {justSubmitted && (
        <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          <strong>Request Submitted:</strong> A development notification preview was logged for{' '}
          <span className="font-mono">{request.requesterPicEmail}</span> (no real email sent) and
          Stage 1 approval was routed to{' '}
          <strong>{activeStage?.assignedApproverName ?? "Requester's Department Manager"}</strong>.
        </div>
      )}

      {/* Approver Action Panel (strictly visible when current user owns active stage) */}
      {canCurrentUserAct && activeStage && (
        <section className="bg-blue-50 border-2 border-navy-700 rounded-lg p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-navy-900">
                Action Required: Stage {activeStage.stageNumber} — {activeStage.stageName}
              </h3>
              <p className="text-xs text-slate-700">
                Assigned Role: <strong>{activeStage.expectedRoleLabel}</strong> ({currentUser?.displayName})
              </p>
            </div>
          </div>

          {actionError && (
            <div role="alert" className="flex items-center gap-2 p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          <div>
            <label htmlFor="approver-comments" className="block text-xs font-semibold text-navy-900 mb-1">
              Review Comments <span className="text-slate-500 font-normal">(Optional for approval, mandatory for rejection)</span>
            </label>
            <textarea
              id="approver-comments"
              rows={2}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Enter approval remarks or rejection reason..."
              className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => handleOpenDecision('reject')}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-red-700 hover:bg-red-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" />
              Reject Request
            </button>
            <button
              type="button"
              onClick={() => handleOpenDecision('approve')}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              Approve Stage {activeStage.stageNumber}
            </button>
          </div>
        </section>
      )}

      {/* Screen Navigation Tabs (Details / Approval Timeline / Audit History / Notifications) */}
      <div className="border-b border-slate-300 flex gap-1 overflow-x-auto">
        {[
          { key: 'details', label: 'Request Details', icon: FileText },
          { key: 'timeline', label: 'Approval Timeline (5 Stages)', icon: Clock },
          { key: 'audit', label: `Audit History (${auditEvents.length})`, icon: History },
          { key: 'notifications', label: `Dev Email Previews (${notifications.length})`, icon: Mail }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as DetailTab)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap ${
                active
                  ? 'border-navy-800 text-navy-900 bg-white rounded-t'
                  : 'border-transparent text-slate-600 hover:text-navy-900'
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
          <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3 bg-navy-900 text-white">
              <h3 className="text-sm font-semibold">Specification Change Information</h3>
            </div>
            <dl className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Change No.</dt>
                <dd className="mt-0.5 font-mono font-semibold text-navy-900">
                  {request.changeNo || 'Auto-generated upon submission'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Type</dt>
                <dd className="mt-0.5 text-slate-800">{request.requestType || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Location / Division</dt>
                <dd className="mt-0.5 text-slate-800">{request.locationDivision || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Line</dt>
                <dd className="mt-0.5 text-slate-800">{request.line || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Operation</dt>
                <dd className="mt-0.5 text-slate-800">{request.operation || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">Purpose</dt>
                <dd className="mt-0.5 text-slate-800">
                  {request.purpose || '—'}
                  {request.purpose === 'Other' && request.purposeOtherDetail
                    ? ` — ${request.purposeOtherDetail}`
                    : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">
                  Changing Point <span className="text-red-600">*</span>
                </dt>
                <dd className="mt-0.5 font-medium text-navy-900">{request.changingPoint || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">
                  Requester&apos;s Department
                </dt>
                <dd className="mt-0.5 text-slate-800">{request.requesterDepartmentName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-slate-500">
                  Requester&apos;s PIC Email ID
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800">
                  {request.requesterPicEmail}
                </dd>
              </div>
            </dl>
          </section>

          <section className="bg-white rounded-lg border border-slate-200 shadow-sm p-5">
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
        <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-navy-900 text-white flex items-center justify-between">
            <h3 className="text-sm font-semibold">Sequential Approval Timeline (Stages 1–5)</h3>
            <span className="text-xs text-blue-200">
              {request.submittedAt
                ? `Submitted: ${new Date(request.submittedAt).toLocaleString()}`
                : 'Not yet submitted'}
            </span>
          </div>

          {request.status === 'FINAL_APPROVED' && (
            <div className="mx-5 mt-5 p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between">
              <span>
                <strong>Final Approved:</strong> All 5 sequential approval stages completed and requester notification logged.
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
            <div className="p-5 space-y-4">
              {request.approvalStages.map((stage) => {
                const isCurrent =
                  request.status === 'IN_APPROVAL' &&
                  stage.stageNumber === request.currentStage &&
                  stage.status === 'PENDING';

                return (
                  <div
                    key={stage.id}
                    className={`rounded-lg border p-4 transition-colors ${
                      isCurrent
                        ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-300'
                        : stage.status === 'REJECTED'
                        ? 'border-red-300 bg-red-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-navy-900 text-white text-xs font-bold">
                            {stage.stageNumber}
                          </span>
                          <h4 className="text-sm font-bold text-navy-900">{stage.stageName}</h4>
                          <StageStatusBadge status={stage.status} />
                        </div>
                        <p className="text-xs text-slate-600 mt-1 ml-8">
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
                          <span>Awaiting turn</span>
                        )}
                      </div>
                    </div>

                    {stage.comments && (
                      <div className="mt-2.5 ml-8 p-2.5 rounded bg-slate-50 border border-slate-200 text-xs text-slate-700">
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
        <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-navy-900 text-white">
            <h3 className="text-sm font-semibold">Chronological Audit History</h3>
          </div>
          {auditEvents.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">No audit events recorded.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Timestamp</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Actor</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Action</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-navy-900">{ev.actorName}</div>
                        <div className="text-slate-500">{ev.actorRole}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{ev.action}</td>
                      <td className="px-4 py-3 text-slate-700">{ev.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 4: Development Notification Logs / Email Preview */}
      {activeTab === 'notifications' && (
        <section className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Development Notification Logs &amp; Email Previews</h3>
            <span className="text-xs text-blue-200">
              Development Preview Only — No real emails are sent (localhost links are for local testing only)
            </span>
          </div>
          {notifications.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No notifications logged for this request yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {notifications.map((n) => (
                <div key={n.id} className="p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-navy-900">{n.subject}</span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      Stage {n.stageNumber} &bull; {n.eventType}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    To: <strong>{n.recipientName}</strong> (&lt;{n.recipientEmail}&gt;) &bull;{' '}
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                  <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded p-2.5 whitespace-pre-wrap">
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
            ? `Approve ${request.changeNo} at Stage ${activeStage?.stageNumber} (${activeStage?.stageName})?`
            : `Reject ${request.changeNo} at Stage ${activeStage?.stageNumber}? This will stop the approval workflow and notify the requester.`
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
