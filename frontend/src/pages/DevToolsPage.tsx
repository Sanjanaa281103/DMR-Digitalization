import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wrench,
  Mail,
  History,
  GitBranch,
  RefreshCw,
  Send,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  Loader2
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import { AuditEvent, NotificationLog } from '../types';

interface DevEnvironmentStatus {
  nodeEnv: string;
  dataStore: string;
  notificationAdapter: string;
  directoryAdapter: string;
  partMasterAdapter: string;
  smtpTestMode: boolean;
  smtpTestRecipientConfigured: boolean;
  safeTestEmailAllowed: boolean;
}

interface DevRequestSummary {
  id: string;
  changeNo: string | null;
  status: string;
  currentStage: number;
  requestType: string | null;
  requesterDepartmentName: string;
  updatedAt: string;
  failedNotifications: number;
  totalNotifications: number;
  nextStage: {
    stageNumber: number;
    stageName: string;
    approvalPolicy: string;
    completedApprovals: number;
    requiredApprovals: number;
    expectedApprovers: Array<{
      employeeCode: string;
      displayName: string;
      email: string;
    }>;
  } | null;
}

interface DevOverviewResponse {
  environment: DevEnvironmentStatus;
  requests: DevRequestSummary[];
  notifications: NotificationLog[];
  auditEvents: AuditEvent[];
}

const TEST_EMAIL_EVENTS = [
  'SUBMISSION_CONFIRMATION',
  'APPROVAL_REQUEST',
  'STAGE_COMPLETED',
  'REJECTED',
  'FINAL_APPROVED'
] as const;

export const DevToolsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const isDeveloper = Boolean(currentUser?.isDeveloper);

  const [tab, setTab] = useState<'requests' | 'notifications' | 'audit'>('requests');
  const [data, setData] = useState<DevOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [testEventType, setTestEventType] = useState<(typeof TEST_EMAIL_EVENTS)[number]>(
    'APPROVAL_REQUEST'
  );
  const [testRequestId, setTestRequestId] = useState('');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    if (!isDeveloper) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<DevOverviewResponse>('/dev-tools/overview');
      setData(res);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load developer testing overview.'
      });
    } finally {
      setLoading(false);
    }
  }, [isDeveloper]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleRetryNotification = async (id: string) => {
    setRetryingId(id);
    setBanner(null);
    try {
      const res = await apiFetch<{ notification: NotificationLog }>(
        `/dev-tools/notifications/${encodeURIComponent(id)}/retry`,
        { method: 'POST' }
      );
      setBanner({
        type: res.notification.status === 'FAILED' ? 'err' : 'ok',
        text: `Notification retry finished with status "${res.notification.status}".`
      });
      await loadOverview();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to retry notification.'
      });
    } finally {
      setRetryingId(null);
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTest(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ notification: NotificationLog }>('/dev-tools/test-email', {
        method: 'POST',
        body: JSON.stringify({
          eventType: testEventType,
          requestId: testRequestId || undefined
        })
      });
      setBanner({
        type: res.notification.status === 'FAILED' ? 'err' : 'ok',
        text: `Test email trigger (${testEventType}) logged with status "${res.notification.status}".`
      });
      await loadOverview();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send test email trigger.'
      });
    } finally {
      setSendingTest(false);
    }
  };

  if (!isDeveloper) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-lg mx-auto text-center space-y-3 shadow-sm mt-6">
        <div className="w-12 h-12 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6 text-red-700" />
        </div>
        <h2 className="text-lg font-bold text-navy-900">Access Restricted</h2>
        <p className="text-sm text-slate-600">
          Developer Testing Tools are restricted to authorized non-production developer accounts.
        </p>
        <Link
          to="/dashboard"
          className="inline-flex items-center px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-blue-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-3 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-4 h-4" />
            <h2 className="text-sm sm:text-base font-bold">
              Developer Testing Tools (Non-Production Only)
            </h2>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {data && (
          <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#f8fbfe] border-b border-slate-200">
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Environment</div>
              <div className="font-bold text-[#0f2b5c] mt-0.5">{data.environment.nodeEnv}</div>
            </div>
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Data Store</div>
              <div className="font-bold text-[#0f2b5c] mt-0.5">{data.environment.dataStore}</div>
            </div>
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Directory / Parts</div>
              <div className="font-bold text-[#0f2b5c] mt-0.5">
                {data.environment.directoryAdapter} / {data.environment.partMasterAdapter}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Email Safety</div>
              <div
                className={`font-bold mt-0.5 ${
                  data.environment.safeTestEmailAllowed ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {data.environment.notificationAdapter}
                {data.environment.notificationAdapter === 'smtp'
                  ? data.environment.smtpTestMode
                    ? ' (Test Mode ON)'
                    : ' (Test Mode OFF)'
                  : ''}
              </div>
            </div>
          </div>
        )}

        {banner && (
          <div
            role="status"
            className={`mx-4 mt-4 rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
              banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {banner.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        <div className="px-4 pt-3 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 ${
              tab === 'requests'
                ? 'border-[#185fa8] text-[#0f4c81]'
                : 'border-transparent text-slate-600 hover:text-navy-900'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Workflow &amp; Next Approver ({data?.requests.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('notifications')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 ${
              tab === 'notifications'
                ? 'border-[#185fa8] text-[#0f4c81]'
                : 'border-transparent text-slate-600 hover:text-navy-900'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email Triggers &amp; Logs ({data?.notifications.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 ${
              tab === 'audit'
                ? 'border-[#185fa8] text-[#0f4c81]'
                : 'border-transparent text-slate-600 hover:text-navy-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Audit &amp; Overrides ({data?.auditEvents.length ?? 0})
          </button>
        </div>

        <div className="p-4">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading developer testing data...
            </div>
          ) : tab === 'requests' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="py-2 px-3 font-semibold">Change No. / ID</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold">Next Stage / Approver</th>
                    <th className="py-2 px-3 font-semibold">Notifications</th>
                    <th className="py-2 px-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.requests ?? []).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[#0f2b5c]">{r.changeNo ?? 'Pending'}</div>
                        <div className="font-mono text-[10.5px] text-slate-500">{r.id}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold">{r.status}</span>
                        <div className="text-[10.5px] text-slate-500">
                          Stage {r.currentStage}/5 &bull; {r.requesterDepartmentName}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {r.nextStage ? (
                          <div>
                            <div className="font-semibold text-[#0f2b5c]">
                              Stage {r.nextStage.stageNumber}: {r.nextStage.stageName} (
                              {r.nextStage.completedApprovals}/{r.nextStage.requiredApprovals})
                            </div>
                            <div className="text-[10.5px] text-slate-600">
                              {r.nextStage.expectedApprovers.length > 0
                                ? r.nextStage.expectedApprovers
                                    .map((a) => `${a.displayName} (${a.employeeCode})`)
                                    .join(', ')
                                : 'No assigned approvers'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span>{r.totalNotifications} total</span>
                        {r.failedNotifications > 0 && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold">
                            {r.failedNotifications} failed
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Link
                          to={`/requests/${r.id}`}
                          className="inline-flex items-center px-2.5 py-1 rounded border border-blue-200 text-[#0f4c81] hover:bg-blue-50 font-semibold"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {(data?.requests.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No requests found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : tab === 'notifications' ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-blue-200 bg-[#f8fbfe] p-3 flex flex-wrap items-end gap-3 text-xs">
                <div>
                  <label className="block text-[10.5px] font-semibold uppercase text-slate-600 mb-1">
                    Test Event Trigger
                  </label>
                  <select
                    value={testEventType}
                    onChange={(e) =>
                      setTestEventType(e.target.value as (typeof TEST_EMAIL_EVENTS)[number])
                    }
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  >
                    {TEST_EMAIL_EVENTS.map((evt) => (
                      <option key={evt} value={evt}>
                        {evt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-semibold uppercase text-slate-600 mb-1">
                    Request (optional)
                  </label>
                  <select
                    value={testRequestId}
                    onChange={(e) => setTestRequestId(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs min-w-[200px]"
                  >
                    <option value="">General Test Preview</option>
                    {(data?.requests ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.changeNo ?? r.id} ({r.status})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleSendTestEmail}
                  disabled={sendingTest || !data?.environment.safeTestEmailAllowed}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#0f4c81] hover:bg-[#0d3f6b] text-white font-semibold disabled:opacity-50"
                >
                  {sendingTest ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Send Safe Test Trigger
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <th className="py-2 px-3 font-semibold">Event / Stage</th>
                      <th className="py-2 px-3 font-semibold">Recipient</th>
                      <th className="py-2 px-3 font-semibold">Status</th>
                      <th className="py-2 px-3 font-semibold">Time</th>
                      <th className="py-2 px-3 font-semibold text-right">Retry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data?.notifications ?? []).map((n) => (
                      <tr key={n.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3">
                          <div className="font-semibold text-[#0f2b5c]">{n.eventType}</div>
                          <div className="text-[10.5px] text-slate-500">
                            Stage {n.stageNumber} &bull; {n.changeNo}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div>{n.recipientName}</div>
                          <div className="text-[10.5px] text-slate-500">{n.recipientEmail}</div>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold ${
                              n.status === 'FAILED'
                                ? 'bg-red-100 text-red-700'
                                : n.status === 'SENT'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-blue-50 text-[#0f4c81]'
                            }`}
                          >
                            {n.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {new Date(n.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {n.status === 'FAILED' ? (
                            <button
                              type="button"
                              onClick={() => handleRetryNotification(n.id)}
                              disabled={retryingId === n.id || !data?.environment.safeTestEmailAllowed}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 font-semibold disabled:opacity-50"
                            >
                              {retryingId === n.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Retry
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <th className="py-2 px-3 font-semibold">Action</th>
                    <th className="py-2 px-3 font-semibold">Actor</th>
                    <th className="py-2 px-3 font-semibold">Summary</th>
                    <th className="py-2 px-3 font-semibold">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.auditEvents ?? []).map((evt) => (
                    <tr
                      key={evt.id}
                      className={
                        evt.action === 'ELIGIBILITY_OVERRIDE_FOR_TESTING'
                          ? 'bg-amber-50/70'
                          : 'hover:bg-slate-50'
                      }
                    >
                      <td className="py-2 px-3 font-mono text-[11px] font-semibold text-[#0f2b5c]">
                        {evt.action}
                      </td>
                      <td className="py-2 px-3">
                        <div>{evt.actorName}</div>
                        <div className="text-[10.5px] text-slate-500">{evt.actorRole}</div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{evt.summary}</td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                        {new Date(evt.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
