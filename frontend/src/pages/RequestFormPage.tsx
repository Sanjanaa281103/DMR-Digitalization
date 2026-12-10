import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save, Send, AlertCircle, GitBranch } from 'lucide-react';
import { ChangePointTable } from '../components/ChangePointTable';
import { ConfirmModal } from '../components/ConfirmModal';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../services/apiClient';
import {
  ChangePointRow,
  ChangeRequest,
  Department,
  LINE_OPTIONS,
  LOCATION_DIVISIONS,
  REQUEST_TYPES
} from '../types';

const CHANGE_NO_PLACEHOLDER = 'Auto-generated after GPS TL/GL approval';

export const RequestFormPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const isEditingDraft = Boolean(id);
  const navigate = useNavigate();
  const { currentUser } = useAuth();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [changeNoDisplay, setChangeNoDisplay] = useState<string>(CHANGE_NO_PLACEHOLDER);
  const [submitAttemptKey, setSubmitAttemptKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );
  const [requestType, setRequestType] = useState<string>('');
  const [locationDivision, setLocationDivision] = useState<string>('');
  const [line, setLine] = useState<string>('');
  const [operation, setOperation] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [changingPoint, setChangingPoint] = useState<string>('');

  // Final Section: Department selection (on form, not tied to login) & Requester PIC Email ID
  const [requesterDeptId, setRequesterDeptId] = useState<string>('');
  const [requesterPicEmail, setRequesterPicEmail] = useState<string>(currentUser?.email ?? '');

  const [rows, setRows] = useState<ChangePointRow[]>([
    {
      slNo: 1,
      gpsPartNumber: '',
      itemDescriptionSpec: '',
      presentValue: '',
      proposedValue: '',
      remarks: ''
    }
  ]);

  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmLeaveAction, setConfirmLeaveAction] = useState<(() => void) | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const deptRes = await apiFetch<{ departments: Department[] }>('/departments');
        if (!active) return;
        setDepartments(deptRes.departments);

        if (id) {
          const reqRes = await apiFetch<{ request: ChangeRequest }>(`/requests/${id}`);
          if (!active) return;
          const r = reqRes.request;
          setChangeNoDisplay(r.changeNo || CHANGE_NO_PLACEHOLDER);
          setRequestType(r.requestType ?? '');
          setLocationDivision(r.locationDivision ?? '');
          setLine(r.line ?? '');
          setOperation(r.operation ?? '');
          setPurpose(r.purpose ?? '');
          setChangingPoint(r.changingPoint ?? '');
          setRequesterDeptId(r.requesterDeptId);
          setRequesterPicEmail(r.requesterPicEmail);
          setRows(
            r.items.length > 0
              ? r.items.map((item) => ({
                  id: item.id,
                  slNo: item.slNo,
                  gpsPartNumber: item.gpsPartNumber,
                  itemDescriptionSpec: item.itemDescriptionSpec,
                  presentValue: item.presentValue,
                  proposedValue: item.proposedValue,
                  remarks: item.remarks ?? ''
                }))
              : []
          );
        } else {
          setChangeNoDisplay(CHANGE_NO_PLACEHOLDER);
          if (currentUser?.email) {
            setRequesterPicEmail(currentUser.email);
          }
        }
      } catch (err) {
        if (active) {
          setBannerError(err instanceof Error ? err.message : 'Failed to load form data');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [id, currentUser?.email]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const buildPayload = () => ({
    requestType: requestType || null,
    locationDivision: locationDivision || null,
    line: line || null,
    operation: operation || null,
    purpose: purpose || null,
    purposeOtherDetail: null,
    changingPoint: changingPoint || null,
    requesterDeptId,
    requesterPicEmail,
    items: rows.map((r) => ({
      gpsPartNumber: r.gpsPartNumber,
      itemDescriptionSpec: r.itemDescriptionSpec,
      presentValue: r.presentValue,
      proposedValue: r.proposedValue,
      remarks: r.remarks || null
    }))
  });

  const validateBeforeSubmitClient = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (!requestType.trim()) {
      errs['requestType'] = 'Type is required.';
    }
    if (!locationDivision.trim()) {
      errs['locationDivision'] = 'Location/Division is required.';
    }
    if (!line.trim()) {
      errs['line'] = 'Line is required.';
    }
    if (!operation.trim()) {
      errs['operation'] = 'Operation is required.';
    }
    if (!purpose.trim()) {
      errs['purpose'] = 'Purpose is required.';
    }
    if (!changingPoint.trim()) {
      errs['changingPoint'] = 'Changing Point is required.';
    }
    if (!requesterDeptId.trim()) {
      errs['requesterDeptId'] = "Requester's Department is required.";
    }
    if (!requesterPicEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterPicEmail.trim())) {
      errs['requesterPicEmail'] = "Requester's PIC Email ID must be a valid email address.";
    }
    if (rows.length === 0) {
      errs['items'] = 'At least one Change Point Information row is required before submission.';
    } else {
      rows.forEach((row, idx) => {
        if (!row.gpsPartNumber.trim()) {
          errs[`items.${idx}.gpsPartNumber`] = 'GPS Part Number is required.';
        }
        if (!row.itemDescriptionSpec.trim()) {
          errs[`items.${idx}.itemDescriptionSpec`] = 'Select a valid GPS Part Number from the list.';
        }
        if (!row.presentValue.trim()) {
          errs[`items.${idx}.presentValue`] = 'Present value is required.';
        }
      });
    }
    return errs;
  };

  const handleSaveDraft = async () => {
    setBannerError(null);
    setBannerSuccess(null);
    setFieldErrors({});
    setSavingDraft(true);
    try {
      const payload = buildPayload();
      let saved: ChangeRequest;
      if (id) {
        const res = await apiFetch<{ request: ChangeRequest }>(`/requests/${id}/draft`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        saved = res.request;
      } else {
        const res = await apiFetch<{ request: ChangeRequest }>('/requests/drafts', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        saved = res.request;
      }
      setDirty(false);
      setChangeNoDisplay(saved.changeNo || CHANGE_NO_PLACEHOLDER);
      setBannerSuccess(
        `Saved successfully (Reference ID: ${saved.id}). Official Change No. will be assigned after GPS TL/GL approval.`
      );
      if (!id) {
        navigate(`/requests/${saved.id}/edit`, { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setBannerError(err instanceof Error ? err.message : 'Failed to save draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleOpenSubmitConfirm = () => {
    setBannerError(null);
    setBannerSuccess(null);
    const clientErrors = validateBeforeSubmitClient();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setBannerError('Please resolve the highlighted mandatory and validation errors before submitting.');
      return;
    }
    setFieldErrors({});
    setConfirmSubmitOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setBannerError(null);
    try {
      const payload = buildPayload();
      const endpoint = id ? `/requests/${id}/submit` : '/requests/submit';
      const res = await apiFetch<{ request: ChangeRequest }>(endpoint, {
        method: 'POST',
        headers: {
          'x-idempotency-key': submitAttemptKey
        },
        body: JSON.stringify(payload)
      });
      setDirty(false);
      setConfirmSubmitOpen(false);
      navigate(`/requests/${res.request.id}`, {
        state: { justSubmitted: true }
      });
    } catch (err) {
      setConfirmSubmitOpen(false);
      // Generate a fresh key if validation/business error failed so next attempt isn't cached
      setSubmitAttemptKey(
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`
      );
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setBannerError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNavigateSafely = (dest: string) => {
    if (dirty) {
      setConfirmLeaveAction(() => () => navigate(dest));
    } else {
      navigate(dest);
    }
  };

  const selectedDept = departments.find((d) => d.id === requesterDeptId);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-card">
        <div className="w-7 h-7 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-600">
          Loading GPS Part Specification Change Request form...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white px-6 py-4 rounded-xl border border-slate-200 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => handleNavigateSafely('/my-requests')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div>
            <h2 className="text-xl font-bold text-navy-900 tracking-tight">
              {isEditingDraft
                ? 'Edit Change Request'
                : 'Create GPS Part Specification Change Request'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Fields marked with <span className="text-red-600 font-bold">*</span> are mandatory before submission.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-navy-50 text-navy-800 border border-navy-200">
          Form Ref: DMR1213
        </span>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-card"
        >
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 shadow-card">
          {bannerSuccess}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleOpenSubmitConfirm();
        }}
        className="space-y-6"
      >
        {/* Specification Change Information */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
          <div className="px-6 py-3.5 bg-navy-900 text-white flex items-center justify-between">
            <h3 className="text-sm font-semibold tracking-tight">
              1. Specification Change Information
            </h3>
            <span className="text-[11px] text-blue-200">DMR1213 Header Fields</span>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {/* Change No. */}
            <div>
              <label
                htmlFor="field-change-no"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Change No.
              </label>
              <input
                id="field-change-no"
                type="text"
                readOnly
                value={changeNoDisplay}
                placeholder={CHANGE_NO_PLACEHOLDER}
                className="w-full h-10 rounded-lg border border-slate-300 bg-slate-100 px-3.5 text-sm font-medium text-slate-600 cursor-not-allowed"
              />
            </div>

            {/* Type */}
            <div>
              <label
                htmlFor="field-type"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Type <span className="text-red-600 font-bold">*</span>
              </label>
              <select
                id="field-type"
                value={requestType}
                onChange={(e) => {
                  setRequestType(e.target.value);
                  setDirty(true);
                }}
                className={`w-full h-10 rounded-lg border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                  fieldErrors['requestType']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              >
                <option value="">-- Select Type --</option>
                {REQUEST_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              {fieldErrors['requestType'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['requestType']}</p>
              )}
            </div>

            {/* Location / Division */}
            <div>
              <label
                htmlFor="field-location"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Location / Division <span className="text-red-600 font-bold">*</span>
              </label>
              <select
                id="field-location"
                value={locationDivision}
                onChange={(e) => {
                  setLocationDivision(e.target.value);
                  setDirty(true);
                }}
                className={`w-full h-10 rounded-lg border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                  fieldErrors['locationDivision']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              >
                <option value="">-- Select Location / Division --</option>
                {LOCATION_DIVISIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
              {fieldErrors['locationDivision'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['locationDivision']}</p>
              )}
            </div>

            {/* Line */}
            <div>
              <label
                htmlFor="field-line"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Line <span className="text-red-600 font-bold">*</span>
              </label>
              <select
                id="field-line"
                value={line}
                onChange={(e) => {
                  setLine(e.target.value);
                  setDirty(true);
                }}
                className={`w-full h-10 rounded-lg border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                  fieldErrors['line']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              >
                <option value="">-- Select Line --</option>
                {LINE_OPTIONS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              {fieldErrors['line'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['line']}</p>
              )}
            </div>

            {/* Operation */}
            <div>
              <label
                htmlFor="field-operation"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Operation <span className="text-red-600 font-bold">*</span>
              </label>
              <input
                id="field-operation"
                type="text"
                value={operation}
                onChange={(e) => {
                  setOperation(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. OP-20 / Sub-Assembly"
                className={`w-full h-10 rounded-lg border px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                  fieldErrors['operation']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              />
              {fieldErrors['operation'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['operation']}</p>
              )}
            </div>

            {/* Purpose */}
            <div>
              <label
                htmlFor="field-purpose"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Purpose <span className="text-red-600 font-bold">*</span>
              </label>
              <input
                id="field-purpose"
                type="text"
                value={purpose}
                onChange={(e) => {
                  setPurpose(e.target.value);
                  setDirty(true);
                }}
                placeholder="Enter purpose of part specification change"
                className={`w-full h-10 rounded-lg border px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                  fieldErrors['purpose']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              />
              {fieldErrors['purpose'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['purpose']}</p>
              )}
            </div>

            {/* Changing Point */}
            <div className="md:col-span-2 lg:col-span-3">
              <label
                htmlFor="field-changing-point"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
              >
                Changing Point <span className="text-red-600 font-bold">*</span>
              </label>
              <input
                id="field-changing-point"
                type="text"
                value={changingPoint}
                onChange={(e) => {
                  setChangingPoint(e.target.value);
                  setDirty(true);
                }}
                placeholder="Enter changing point details"
                className={`w-full h-10 rounded-lg border px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                  fieldErrors['changingPoint']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              />
              {fieldErrors['changingPoint'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['changingPoint']}</p>
              )}
            </div>
          </div>
        </section>

        {/* Change Point Information Table */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-card p-6">
          <ChangePointTable
            rows={rows}
            onChange={(nextRows) => {
              setRows(nextRows);
              setDirty(true);
            }}
            fieldErrors={fieldErrors}
          />
        </section>

        {/* Final Section: Requester Department & PIC Email ID */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
          <div className="px-6 py-3.5 bg-navy-900 text-white flex items-center justify-between">
            <h3 className="text-sm font-semibold tracking-tight">
              3. Requester Department &amp; Approval Routing
            </h3>
            <span className="text-[11px] text-blue-200">5-Stage Sequential Chain</span>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="field-dept"
                  className="block text-xs font-semibold uppercase tracking-wide text-navy-900 mb-1.5"
                >
                  Requester&apos;s Department <span className="text-red-600 font-bold">*</span>
                </label>
                <select
                  id="field-dept"
                  value={requesterDeptId}
                  onChange={(e) => {
                    setRequesterDeptId(e.target.value);
                    setDirty(true);
                  }}
                  className={`w-full h-10 rounded-lg border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                    fieldErrors['requesterDeptId']
                      ? 'border-red-500 bg-red-50'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  <option value="">-- Select Requester Department --</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
                {fieldErrors['requesterDeptId'] && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors['requesterDeptId']}</p>
                )}
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Approval routing uses the approved department-to-approver mapping for this department.
                </p>
              </div>

              <div>
                <label
                  htmlFor="field-pic-email"
                  className="block text-xs font-semibold uppercase tracking-wide text-navy-900 mb-1.5"
                >
                  Requester&apos;s PIC Email ID <span className="text-red-600 font-bold">*</span>
                </label>
                <input
                  id="field-pic-email"
                  type="email"
                  value={requesterPicEmail}
                  onChange={(e) => {
                    setRequesterPicEmail(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="pic.name@example.invalid"
                  className={`w-full h-10 rounded-lg border px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                    fieldErrors['requesterPicEmail']
                      ? 'border-red-500 bg-red-50'
                      : 'border-slate-300 bg-white'
                  }`}
                />
                {fieldErrors['requesterPicEmail'] && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors['requesterPicEmail']}</p>
                )}
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Used for requester confirmation, rejection, and Final Approved notifications.
                </p>
              </div>
            </div>

            {selectedDept?.approvalChainPreview && (
              <div className="p-4 rounded-xl bg-navy-50/80 border border-navy-200 text-xs text-navy-900 space-y-2.5">
                <div className="font-bold flex items-center gap-1.5 text-navy-900">
                  <GitBranch className="w-4 h-4 text-navy-700" />
                  Sequential Approval Chain for {selectedDept.name}
                </div>
                <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {[
                    {
                      step: 1,
                      role: "Requester's Dept Manager",
                      name: selectedDept.approvalChainPreview.deptManagerName
                    },
                    {
                      step: 2,
                      role: "Requester's Dept HOD",
                      name: selectedDept.approvalChainPreview.deptHodName
                    },
                    {
                      step: 3,
                      role: 'GPS Dept TL/GL',
                      name: selectedDept.approvalChainPreview.gpsTlGlName
                    },
                    {
                      step: 4,
                      role: 'GPS Dept DM',
                      name: selectedDept.approvalChainPreview.gpsDmName
                    },
                    {
                      step: 5,
                      role: 'GPS Manager/HOD',
                      name: selectedDept.approvalChainPreview.gpsHodName
                    }
                  ].map((item) => (
                    <li
                      key={item.step}
                      className="bg-white rounded-lg border border-navy-200/80 p-2.5 shadow-sm"
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider text-navy-600">
                        Stage {item.step}
                      </div>
                      <div className="font-semibold text-navy-900 mt-0.5 truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{item.role}</div>
                    </li>
                  ))}
                </ol>
                <p className="text-[11px] text-slate-600">
                  After Stage 5 (GPS Manager/HOD) approval, status becomes <strong>Final Approved</strong> and the requester is notified.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Form Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-6 py-4 rounded-xl border border-slate-200 shadow-card">
          <button
            type="button"
            onClick={() => handleNavigateSafely('/my-requests')}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft || submitting}
              className="h-10 inline-flex items-center gap-1.5 px-4 rounded-lg border border-navy-700 bg-white hover:bg-navy-50 text-navy-800 text-sm font-semibold transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {savingDraft ? 'Saving Draft...' : 'Save as Draft'}
            </button>

            <button
              type="submit"
              disabled={savingDraft || submitting}
              className="h-10 inline-flex items-center gap-1.5 px-5 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Submit Request
            </button>
          </div>
        </div>
      </form>

      {/* Final Submission Confirmation Modal */}
      <ConfirmModal
        open={confirmSubmitOpen}
        title="Confirm Change Request Submission"
        description={`Submit this GPS Part Specification Change Request with ${rows.length} Change Point row(s)? Once submitted, it will enter the sequential approval workflow starting at Stage 1 (Requester's Department Manager).`}
        confirmLabel="Confirm & Submit"
        loading={submitting}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmSubmitOpen(false)}
      >
        <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs space-y-1 text-slate-700">
          <div>
            <strong>Changing Point:</strong> {changingPoint}
          </div>
          <div>
            <strong>Department:</strong> {selectedDept?.name ?? requesterDeptId}
          </div>
          <div>
            <strong>PIC Email:</strong> {requesterPicEmail}
          </div>
        </div>
      </ConfirmModal>

      {/* Unsaved Changes Confirmation Modal */}
      <ConfirmModal
        open={Boolean(confirmLeaveAction)}
        title="Unsaved Changes"
        description="You have unsaved changes on this form. Leaving now will discard unsaved edits unless you save as draft first."
        confirmLabel="Discard & Leave"
        cancelLabel="Stay on Form"
        variant="danger"
        onConfirm={() => {
          const fn = confirmLeaveAction;
          setConfirmLeaveAction(null);
          setDirty(false);
          fn?.();
        }}
        onCancel={() => setConfirmLeaveAction(null)}
      />
    </div>
  );
};
