import React, { useCallback, useEffect, useState } from 'react';
import { Settings, Users, Package, Mail, ShieldAlert, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/apiClient';
import {
  ApprovalMapping,
  ApprovalPolicy,
  Department,
  MockPart,
  NotificationLog,
  SystemRole,
  User
} from '../types';

interface SetupOverview {
  departments: Department[];
  users: User[];
  approvalMappings: ApprovalMapping[];
  mockParts: MockPart[];
  adapters: Record<string, string>;
}

export const AdminSetupPage: React.FC = () => {
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.systemRole === 'ADMIN';

  const [setup, setSetup] = useState<SetupOverview | null>(null);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [selectedNotif, setSelectedNotif] = useState<NotificationLog | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Mapping edit state
  const [mappingDrafts, setMappingDrafts] = useState<
    Record<
      string,
      {
        deptManagerId: string;
        deptHodId: string;
        gpsTlGlId: string;
        gpsTlGlIds: string[];
        gpsDmId: string;
        gpsHodId: string;
        gpsHodIds: string[];
        stage3ApprovalPolicy: ApprovalPolicy;
        stage5ApprovalPolicy: ApprovalPolicy;
      }
    >
  >({});

  // New mock user form
  const [newUser, setNewUser] = useState({
    employeeCode: '',
    displayName: '',
    email: '',
    roleTitle: '',
    systemRole: 'REQUESTER' as SystemRole,
    departmentId: ''
  });

  // New mock part form
  const [newPart, setNewPart] = useState({
    gpsPartNumber: '',
    descriptionSpec: '',
    category: 'Connectors',
    defaultUnit: 'Nos'
  });

  const loadData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [setupRes, notifRes] = await Promise.all([
        apiFetch<SetupOverview>('/admin/setup'),
        apiFetch<{ notifications: NotificationLog[] }>('/notifications')
      ]);
      setSetup(setupRes);
      setNotifications(notifRes.notifications);
      const mapState: Record<
        string,
        {
          deptManagerId: string;
          deptHodId: string;
          gpsTlGlId: string;
          gpsTlGlIds: string[];
          gpsDmId: string;
          gpsHodId: string;
          gpsHodIds: string[];
          stage3ApprovalPolicy: ApprovalPolicy;
          stage5ApprovalPolicy: ApprovalPolicy;
        }
      > = {};
      setupRes.approvalMappings.forEach((m) => {
        const tlIds = m.gpsTlGlIds && m.gpsTlGlIds.length > 0 ? m.gpsTlGlIds : [m.gpsTlGlId];
        const hodIds = m.gpsHodIds && m.gpsHodIds.length > 0 ? m.gpsHodIds : [m.gpsHodId];
        mapState[m.departmentId] = {
          deptManagerId: m.deptManagerId,
          deptHodId: m.deptHodId,
          gpsTlGlId: tlIds[0] ?? m.gpsTlGlId,
          gpsTlGlIds: tlIds,
          gpsDmId: m.gpsDmId,
          gpsHodId: hodIds[0] ?? m.gpsHodId,
          gpsHodIds: hodIds,
          stage3ApprovalPolicy: m.stage3ApprovalPolicy ?? 'ANY_ONE',
          stage5ApprovalPolicy: m.stage5ApprovalPolicy ?? 'ANY_ONE'
        };
      });
      setMappingDrafts(mapState);
      if (setupRes.departments.length > 0 && !newUser.departmentId) {
        setNewUser((prev) => ({ ...prev, departmentId: setupRes.departments[0].id }));
      }
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load setup data'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveMapping = async (departmentId: string) => {
    const draft = mappingDrafts[departmentId];
    if (!draft) return;
    setBanner(null);
    try {
      await apiFetch(`/admin/mappings/${departmentId}`, {
        method: 'PUT',
        body: JSON.stringify(draft)
      });
      setBanner({ type: 'ok', text: 'Department approval mapping updated.' });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update mapping'
      });
    }
  };

  const handleAddMockUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch('/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUser)
      });
      setNewUser({
        employeeCode: '',
        displayName: '',
        email: '',
        roleTitle: '',
        systemRole: 'REQUESTER',
        departmentId: setup?.departments[0]?.id ?? ''
      });
      setBanner({ type: 'ok', text: 'Mock user added.' });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create mock user'
      });
    }
  };

  const handleAddMockPart = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch('/admin/parts', {
        method: 'POST',
        body: JSON.stringify(newPart)
      });
      setNewPart({
        gpsPartNumber: '',
        descriptionSpec: '',
        category: 'Connectors',
        defaultUnit: 'Nos'
      });
      setBanner({ type: 'ok', text: 'Sample mock part saved.' });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save mock part'
      });
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-lg mx-auto text-center space-y-3 shadow-card">
        <ShieldAlert className="w-8 h-8 text-red-700 mx-auto" />
        <h2 className="text-lg font-bold text-navy-900">Access Restricted</h2>
        <p className="text-sm text-slate-600">
          Dev / Admin Setup is restricted to authorized development administrators only.
        </p>
      </div>
    );
  }

  if (loading || !setup) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-card">
        <div className="w-7 h-7 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto mb-3" />
        <p className="text-sm text-slate-500">Loading Development / Admin Setup...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-[#eef5fe] via-[#f7faff] to-white rounded-xl border border-blue-200/90 shadow-[0_3px_12px_-4px_rgba(10,35,75,0.1)] overflow-hidden">
        <div
          className="h-[3px] w-full bg-gradient-to-r from-[#0a234b] via-[#185fa8] to-[#0d9488]"
          aria-hidden="true"
        />
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#0b254d] to-[#185fa8] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Settings className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#0b1f44] tracking-tight">
                Development / Admin Setup (Mock Environment)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Configure mock users, department approval mappings, sample GPS parts, and inspect
                development email notification logs.
              </p>
            </div>
          </div>
        </div>
      </div>

      {banner && (
        <div
          role={banner.type === 'err' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl text-sm border shadow-sm ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Active Integration Adapters */}
      <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] p-5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
          Active Pluggable Integration Adapters
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          {Object.entries(setup.adapters).map(([key, name]) => (
            <div key={key} className="p-3 rounded-lg bg-[#f8fbfe] border border-blue-200/80">
              <div className="font-semibold text-navy-900 uppercase">{key}</div>
              <div className="text-slate-600 mt-0.5">{name}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Department Approval Mappings */}
      <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
        <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">
            Department &amp; GPS Approval Mappings (Stages 1–5)
          </h3>
          <span className="text-xs text-blue-100">
            Stages 1–2 use requester&apos;s dept; Stages 3–5 use GPS dept mapping
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-xs uppercase text-[#0F3554] border-b border-[#D2E4EE]">
              <tr>
                <th className="px-4 py-2.5 text-left font-semibold">Department</th>
                <th className="px-4 py-2.5 text-left font-semibold">Dept Manager (Stage 1)</th>
                <th className="px-4 py-2.5 text-left font-semibold">Dept HOD (Stage 2)</th>
                <th className="px-4 py-2.5 text-left font-semibold">GPS TL/GL (Stage 3)</th>
                <th className="px-4 py-2.5 text-left font-semibold">GPS DM (Stage 4)</th>
                <th className="px-4 py-2.5 text-left font-semibold">GPS Mgr/HOD (Stage 5)</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {setup.departments.map((dept) => {
                const draft = mappingDrafts[dept.id] ?? {
                  deptManagerId: '',
                  deptHodId: '',
                  gpsTlGlId: '',
                  gpsTlGlIds: [],
                  gpsDmId: '',
                  gpsHodId: '',
                  gpsHodIds: [],
                  stage3ApprovalPolicy: 'ANY_ONE' as ApprovalPolicy,
                  stage5ApprovalPolicy: 'ANY_ONE' as ApprovalPolicy
                };
                const toggleMultiApprover = (
                  key: 'gpsTlGlIds' | 'gpsHodIds',
                  primaryKey: 'gpsTlGlId' | 'gpsHodId',
                  userId: string
                ) => {
                  const current = draft[key];
                  const exists = current.includes(userId);
                  const nextList = exists
                    ? current.length > 1
                      ? current.filter((uid) => uid !== userId)
                      : current
                    : [...current, userId];
                  setMappingDrafts((prev) => ({
                    ...prev,
                    [dept.id]: {
                      ...draft,
                      [key]: nextList,
                      [primaryKey]: nextList[0] ?? ''
                    }
                  }));
                };
                return (
                  <tr key={dept.id} className={dept.isGpsDepartment ? 'bg-blue-50/40' : ''}>
                    <td className="px-4 py-3 font-medium text-navy-900">
                      <div>
                        {dept.name} ({dept.code})
                      </div>
                      {dept.isGpsDepartment && (
                        <span className="text-[11px] font-semibold text-blue-700">
                          Governs Stages 3–5 for all requests
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <select
                        disabled={!isAdmin}
                        value={draft.deptManagerId}
                        onChange={(e) =>
                          setMappingDrafts((prev) => ({
                            ...prev,
                            [dept.id]: { ...draft, deptManagerId: e.target.value }
                          }))
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs disabled:bg-slate-100"
                      >
                        {setup.users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName} ({u.systemRole})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <select
                        disabled={!isAdmin}
                        value={draft.deptHodId}
                        onChange={(e) =>
                          setMappingDrafts((prev) => ({
                            ...prev,
                            [dept.id]: { ...draft, deptHodId: e.target.value }
                          }))
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs disabled:bg-slate-100"
                      >
                        {setup.users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName} ({u.systemRole})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2 align-top">
                      <div className="space-y-1.5 min-w-[190px]">
                        <div className="max-h-24 overflow-y-auto rounded border border-slate-200 bg-white p-1.5 space-y-1">
                          {setup.users
                            .filter(
                              (u) =>
                                u.systemRole === 'GPS_TL_GL' || draft.gpsTlGlIds.includes(u.id)
                            )
                            .map((u) => (
                              <label
                                key={u.id}
                                className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!isAdmin}
                                  checked={draft.gpsTlGlIds.includes(u.id)}
                                  onChange={() =>
                                    toggleMultiApprover('gpsTlGlIds', 'gpsTlGlId', u.id)
                                  }
                                />
                                <span className="truncate">{u.displayName}</span>
                              </label>
                            ))}
                        </div>
                        <select
                          disabled={!isAdmin}
                          aria-label={`${dept.name} Stage 3 approval policy`}
                          value={draft.stage3ApprovalPolicy}
                          onChange={(e) =>
                            setMappingDrafts((prev) => ({
                              ...prev,
                              [dept.id]: {
                                ...draft,
                                stage3ApprovalPolicy: e.target.value as ApprovalPolicy
                              }
                            }))
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1 text-[11px] disabled:bg-slate-100"
                        >
                          <option value="ANY_ONE">Policy: Any 1 Eligible</option>
                          <option value="ALL_REQUIRED">Policy: All Required</option>
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-2 align-top">
                      <select
                        disabled={!isAdmin}
                        value={draft.gpsDmId}
                        onChange={(e) =>
                          setMappingDrafts((prev) => ({
                            ...prev,
                            [dept.id]: { ...draft, gpsDmId: e.target.value }
                          }))
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs disabled:bg-slate-100"
                      >
                        {setup.users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName} ({u.systemRole})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2 align-top">
                      <div className="space-y-1.5 min-w-[190px]">
                        <div className="max-h-24 overflow-y-auto rounded border border-slate-200 bg-white p-1.5 space-y-1">
                          {setup.users
                            .filter(
                              (u) =>
                                u.systemRole === 'GPS_HOD' ||
                                u.systemRole === 'GPS_DM' ||
                                draft.gpsHodIds.includes(u.id)
                            )
                            .map((u) => (
                              <label
                                key={u.id}
                                className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!isAdmin}
                                  checked={draft.gpsHodIds.includes(u.id)}
                                  onChange={() =>
                                    toggleMultiApprover('gpsHodIds', 'gpsHodId', u.id)
                                  }
                                />
                                <span className="truncate">{u.displayName}</span>
                              </label>
                            ))}
                        </div>
                        <select
                          disabled={!isAdmin}
                          aria-label={`${dept.name} Stage 5 approval policy`}
                          value={draft.stage5ApprovalPolicy}
                          onChange={(e) =>
                            setMappingDrafts((prev) => ({
                              ...prev,
                              [dept.id]: {
                                ...draft,
                                stage5ApprovalPolicy: e.target.value as ApprovalPolicy
                              }
                            }))
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1 text-[11px] disabled:bg-slate-100"
                        >
                          <option value="ANY_ONE">Policy: Any 1 Eligible</option>
                          <option value="ALL_REQUIRED">Policy: All Required</option>
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => handleSaveMapping(dept.id)}
                        className="px-3 py-1.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-40"
                      >
                        Save
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mock Users & Sample Parts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Mock Users */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center gap-2">
            <Users className="w-4 h-4" />
            <h3 className="text-sm font-bold tracking-tight">Mock Users ({setup.users.length})</h3>
          </div>
          <div className="p-4 space-y-4">
            <div className="max-h-60 overflow-y-auto border border-slate-200 rounded">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] border-b border-[#D2E4EE]">
                  <tr>
                    <th className="px-3 py-2 text-left">Name</th>
                    <th className="px-3 py-2 text-left">Role</th>
                    <th className="px-3 py-2 text-left">Department</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {setup.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-navy-900">{u.displayName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-3 py-2 font-mono">{u.systemRole}</td>
                      <td className="px-3 py-2">{u.department?.name || u.department?.code}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {isAdmin && (
              <form onSubmit={handleAddMockUser} className="space-y-2 border-t pt-3">
                <div className="text-xs font-semibold text-navy-900">Add Mock User</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="Employee Code (e.g. MOCK-4001)"
                    value={newUser.employeeCode}
                    onChange={(e) => setNewUser({ ...newUser, employeeCode: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    placeholder="Display Name"
                    value={newUser.displayName}
                    onChange={(e) => setNewUser({ ...newUser, displayName: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Email (mock@example.invalid)"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    placeholder="Role Title"
                    value={newUser.roleTitle}
                    onChange={(e) => setNewUser({ ...newUser, roleTitle: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={newUser.systemRole}
                    onChange={(e) =>
                      setNewUser({ ...newUser, systemRole: e.target.value as SystemRole })
                    }
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="REQUESTER">REQUESTER</option>
                    <option value="MANAGER">MANAGER</option>
                    <option value="HOD">HOD</option>
                    <option value="GPS_TL_GL">GPS_TL_GL</option>
                    <option value="GPS_DM">GPS_DM</option>
                    <option value="GPS_HOD">GPS_HOD</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                  <select
                    value={newUser.departmentId}
                    onChange={(e) => setNewUser({ ...newUser, departmentId: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    {setup.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold shadow-sm transition-all"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Mock User
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Sample Mock Parts */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center gap-2">
            <Package className="w-4 h-4" />
            <h3 className="text-sm font-bold tracking-tight">
              Sample Mock GPS Part Catalog ({setup.mockParts.length})
            </h3>
          </div>
          <div className="p-4 space-y-4">
            <div className="max-h-60 overflow-y-auto border border-slate-200 rounded">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] border-b border-[#D2E4EE]">
                  <tr>
                    <th className="px-3 py-2 text-left">Part No.</th>
                    <th className="px-3 py-2 text-left">Description &amp; Spec</th>
                    <th className="px-3 py-2 text-left">Category</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {setup.mockParts.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                        {p.gpsPartNumber}
                      </td>
                      <td className="px-3 py-2">{p.descriptionSpec}</td>
                      <td className="px-3 py-2">{p.category}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {isAdmin && (
              <form onSubmit={handleAddMockPart} className="space-y-2 border-t pt-3">
                <div className="text-xs font-semibold text-navy-900">Add / Update Sample Part</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="GPS Part Number (e.g. MOCK-GPS-009)"
                    value={newPart.gpsPartNumber}
                    onChange={(e) => setNewPart({ ...newPart, gpsPartNumber: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    placeholder="Category (e.g. Hardware)"
                    value={newPart.category}
                    onChange={(e) => setNewPart({ ...newPart, category: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    placeholder="Description & Specification [MOCK]"
                    value={newPart.descriptionSpec}
                    onChange={(e) => setNewPart({ ...newPart, descriptionSpec: e.target.value })}
                    className="col-span-2 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold shadow-sm transition-all"
                >
                  <Plus className="w-3.5 h-3.5" /> Save Sample Part
                </button>
              </form>
            )}
          </div>
        </section>
      </div>

      {/* Development Notification Logs & Email Preview */}
      <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
        <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4" />
            <h3 className="text-sm font-bold tracking-tight">
              Development Notification Logs &amp; Email Preview ({notifications.length})
            </h3>
          </div>
          <span className="text-xs text-blue-100">Mock Email Adapter — No Real Emails Sent</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="lg:col-span-2 max-h-96 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No notifications logged yet.
              </div>
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] border-b border-[#D2E4EE] sticky top-0">
                  <tr>
                    <th className="px-3 py-2 text-left">Change No.</th>
                    <th className="px-3 py-2 text-left">Stage</th>
                    <th className="px-3 py-2 text-left">Recipient</th>
                    <th className="px-3 py-2 text-left">Subject</th>
                    <th className="px-3 py-2 text-right">Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {notifications.map((n) => (
                    <tr
                      key={n.id}
                      onClick={() => setSelectedNotif(n)}
                      className={`cursor-pointer hover:bg-slate-50 ${
                        selectedNotif?.id === n.id ? 'bg-blue-50' : ''
                      }`}
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                        {n.changeNo}
                      </td>
                      <td className="px-3 py-2">Stage {n.stageNumber}</td>
                      <td className="px-3 py-2">
                        <div>{n.recipientName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {n.recipientEmail}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-700">{n.subject}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedNotif(n)}
                          className="text-navy-700 font-semibold underline"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="p-4 bg-slate-50">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Email Preview Pane
            </h4>
            {selectedNotif ? (
              <div className="bg-white border border-slate-200 rounded p-4 space-y-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-500">To:</span>{' '}
                  {selectedNotif.recipientName} &lt;{selectedNotif.recipientEmail}&gt;
                </div>
                <div>
                  <span className="font-semibold text-slate-500">Request:</span>{' '}
                  <span className="font-mono">{selectedNotif.changeNo}</span> (Stage{' '}
                  {selectedNotif.stageNumber})
                </div>
                <div>
                  <span className="font-semibold text-slate-500">Subject:</span>{' '}
                  <strong>{selectedNotif.subject}</strong>
                </div>
                <hr className="border-slate-200" />
                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {selectedNotif.messageBody}
                </p>
                <div className="pt-2 text-[11px] text-slate-400">
                  Channel: {selectedNotif.deliveryChannel} &bull;{' '}
                  {new Date(selectedNotif.createdAt).toLocaleString()}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                Select any notification log entry on the left to preview the email content.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
