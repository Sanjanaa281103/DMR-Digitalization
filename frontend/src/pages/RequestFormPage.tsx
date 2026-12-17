import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save, Send, AlertCircle, GitBranch, Info, FileText } from 'lucide-react';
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

export const RequestFormPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const isEditingDraft = Boolean(id);
  const navigate = useNavigate();
  const { currentUser } = useAuth();

  const [departments, setDepartments] = useState<Department[]>([]);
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

  // Final Section: Automatically populated from authenticated employee profile
  const [requesterDeptId, setRequesterDeptId] = useState<string>(
    currentUser?.departmentId?.trim() ?? ''
  );
  const [requesterPicEmail, setRequesterPicEmail] = useState<string>(
    currentUser?.email?.trim() ?? ''
  );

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

        const authDeptId = currentUser?.departmentId?.trim() ?? '';
        const authEmail = currentUser?.email?.trim() ?? '';

        if (id) {
          const reqRes = await apiFetch<{ request: ChangeRequest }>(`/requests/${id}`);
          if (!active) return;
          const r = reqRes.request;
          setRequestType(r.requestType ?? '');
          setLocationDivision(r.locationDivision ?? '');
          setLine(r.line ?? '');
          setOperation(r.operation ?? '');
          setPurpose(r.purpose ?? '');
          setChangingPoint(r.changingPoint ?? '');
          setRequesterDeptId(authDeptId);
          setRequesterPicEmail(authEmail);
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
          setRequesterDeptId(authDeptId);
          setRequesterPicEmail(authEmail);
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
  }, [id, currentUser?.departmentId, currentUser?.email]);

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
      errs['locationDivision'] = 'Division is required.';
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
    if (deptProfileError) {
      errs['requesterDeptId'] = deptProfileError;
    }
    if (emailProfileError) {
      errs['requesterPicEmail'] = emailProfileError;
    }
    if (mappingUnavailableError) {
      errs['approvalMapping'] = mappingUnavailableError;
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
        if (!row.proposedValue.trim()) {
          errs[`items.${idx}.proposedValue`] = 'Proposed value is required.';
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
  const departmentDisplayValue = selectedDept
    ? `${selectedDept.name} (${selectedDept.code})`
    : currentUser?.department?.name && requesterDeptId
      ? `${currentUser.department.name} (${currentUser.department.code})`
      : '';

  const deptProfileError = !requesterDeptId.trim()
    ? "Requester's Department is unavailable in your authenticated employee profile. Contact an administrator before submitting."
    : !loading && departments.length > 0 && !selectedDept
      ? "Authenticated employee's department is not configured in the department directory."
      : null;

  const emailProfileError =
    !requesterPicEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterPicEmail.trim())
      ? "Requester's PIC Email ID is unavailable or invalid in your authenticated employee profile. Contact an administrator before submitting."
      : null;

  const approvalChain = selectedDept?.approvalChainPreview ?? null;
  const hasIncompleteMapping = Boolean(
    selectedDept &&
      (!approvalChain ||
        !approvalChain.deptManagerName ||
        approvalChain.deptManagerName === 'Unassigned' ||
        !approvalChain.deptHodName ||
        approvalChain.deptHodName === 'Unassigned' ||
        !approvalChain.gpsTlGlName ||
        approvalChain.gpsTlGlName === 'Unassigned' ||
        !approvalChain.gpsDmName ||
        approvalChain.gpsDmName === 'Unassigned' ||
        !approvalChain.gpsHodName ||
        approvalChain.gpsHodName === 'Unassigned')
  );
  const mappingUnavailableError =
    !loading && selectedDept && hasIncompleteMapping
      ? `No complete five-stage department-to-approver mapping is configured for "${selectedDept.name}". Configure all stages in Development/Admin Setup before submitting.`
      : null;

  if (loading) {
    return (
      <div className="bg-white border border-slate-200/95 rounded-xl p-10 text-center shadow-[0_1px_4px_rgba(10,22,45,0.05)]">
        <div className="w-7 h-7 rounded-full border-2 border-blue-200 border-t-[#185fa8] animate-spin mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-600">
          Loading GPS Part Specification Change Request form...
        </p>
      </div>
    );
  }

  const inputBaseClasses =
    'w-full h-10 rounded-lg border px-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400';

  return (
    <div className="space-y-4">
      <div className="bg-gradient-to-r from-[#eef5fe] via-[#f7faff] to-white rounded-xl border border-blue-200/90 shadow-[0_3px_12px_-4px_rgba(10,35,75,0.1)] overflow-hidden">
        <div
          className="h-[3px] w-full bg-gradient-to-r from-[#0a234b] via-[#185fa8] to-[#0d9488]"
          aria-hidden="true"
        />
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleNavigateSafely('/my-requests')}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-white border border-blue-200 text-[#0f4c81] hover:bg-blue-50 hover:border-blue-300 text-xs font-semibold shadow-sm transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div className="h-6 w-px bg-blue-200/80 hidden sm:block" aria-hidden="true" />
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#0b254d] to-[#185fa8] text-white flex items-center justify-center shrink-0 shadow-sm">
                <FileText className="w-4 h-4" aria-hidden="true" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-[#0b1f44] tracking-tight">
                {isEditingDraft
                  ? 'Edit Change Request'
                  : 'Create GPS Part Specification Change Request'}
              </h2>
            </div>
          </div>
        </div>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-[0_1px_4px_rgba(10,22,45,0.05)]"
        >
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 shadow-[0_1px_4px_rgba(10,22,45,0.05)]">
          {bannerSuccess}
        </div>
      )}

      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          handleOpenSubmitConfirm();
        }}
        className="space-y-4"
      >
        {/* Specification Change Information */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-3 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold tracking-tight">
                Specification Change Information
              </h3>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4 bg-white">
            {/* 1. Type* and Note */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-4">
                <label
                  htmlFor="field-type"
                  className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5"
                >
                  1. Type <span className="text-red-600 font-bold">*</span>
                </label>
                <select
                  id="field-type"
                  autoComplete="off"
                  value={requestType}
                  onChange={(e) => {
                    setRequestType(e.target.value);
                    setDirty(true);
                  }}
                  className={`${inputBaseClasses} ${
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

              <div className="md:col-span-8 md:pt-[22px]">
                <div className="min-h-[40px] rounded-lg border border-blue-200/80 bg-[#f4f9fd] px-3.5 py-2 text-xs text-[#0f2b5c] flex items-start sm:items-center gap-2.5 leading-snug shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="w-6 h-6 rounded-full bg-white text-[#0f4c81] border border-blue-200/90 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 shadow-sm">
                    <Info className="w-3.5 h-3.5" aria-hidden="true" />
                  </div>
                  <span>
                    <strong className="font-bold text-[#0f2b5c]">Note:</strong> User has to raise
                    the request for old part and stock should be zero from GPS.
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Content (Division*, Line*, Operation*) */}
            <div
              role="group"
              aria-labelledby="content-group-heading"
              className="rounded-xl border border-blue-200/80 bg-[#f8fbfe] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
            >
              <div className="px-4 py-2.5 bg-[#edf4fb] border-b border-blue-200/70">
                <span
                  id="content-group-heading"
                  className="block text-xs font-bold uppercase tracking-[0.06em] text-[#0f2b5c]"
                >
                  2. Content
                </span>
              </div>

              <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Division * */}
                <div>
                  <label
                    htmlFor="field-location"
                    className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5"
                  >
                    Division <span className="text-red-600 font-bold">*</span>
                  </label>
                  <select
                    id="field-location"
                    autoComplete="off"
                    value={locationDivision}
                    onChange={(e) => {
                      setLocationDivision(e.target.value);
                      setDirty(true);
                    }}
                    className={`${inputBaseClasses} ${
                      fieldErrors['locationDivision']
                        ? 'border-red-500 bg-red-50'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    <option value="">-- Select Division --</option>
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

                {/* Line * */}
                <div>
                  <label
                    htmlFor="field-line"
                    className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5"
                  >
                    Line <span className="text-red-600 font-bold">*</span>
                  </label>
                  <select
                    id="field-line"
                    autoComplete="off"
                    value={line}
                    onChange={(e) => {
                      setLine(e.target.value);
                      setDirty(true);
                    }}
                    className={`${inputBaseClasses} ${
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

                {/* Operation * */}
                <div>
                  <label
                    htmlFor="field-operation"
                    className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5"
                  >
                    Operation <span className="text-red-600 font-bold">*</span>
                  </label>
                  <input
                    id="field-operation"
                    type="text"
                    autoComplete="off"
                    value={operation}
                    onChange={(e) => {
                      setOperation(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="e.g. OP-20 / Sub-Assembly"
                    className={`${inputBaseClasses} ${
                      fieldErrors['operation']
                        ? 'border-red-500 bg-red-50'
                        : 'border-slate-300 bg-white'
                    }`}
                  />
                  {fieldErrors['operation'] && (
                    <p className="text-xs text-red-700 mt-1">{fieldErrors['operation']}</p>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Purpose* and 4. Changing Point* */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {/* 3. Purpose * */}
              <div className="h-full rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)] focus-within:border-blue-300 focus-within:bg-white transition-all duration-150">
                <label
                  htmlFor="field-purpose"
                  className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5"
                >
                  3. Purpose <span className="text-red-600 font-bold">*</span>
                </label>
                <input
                  id="field-purpose"
                  type="text"
                  autoComplete="off"
                  value={purpose}
                  onChange={(e) => {
                    setPurpose(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Enter purpose of part specification change"
                  className={`${inputBaseClasses} ${
                    fieldErrors['purpose']
                      ? 'border-red-500 bg-red-50'
                      : 'border-slate-300 bg-white'
                  }`}
                />
                {fieldErrors['purpose'] && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors['purpose']}</p>
                )}
              </div>

              {/* 4. Changing Point * */}
              <div className="h-full rounded-xl border border-blue-200/80 bg-[#f8fbfe] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)] focus-within:border-blue-300 focus-within:bg-white transition-all duration-150">
                <label
                  htmlFor="field-changing-point"
                  className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5"
                >
                  4. Changing Point <span className="text-red-600 font-bold">*</span>
                </label>
                <input
                  id="field-changing-point"
                  type="text"
                  autoComplete="off"
                  value={changingPoint}
                  onChange={(e) => {
                    setChangingPoint(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Enter changing point details"
                  className={`${inputBaseClasses} ${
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
          </div>
        </section>

        {/* Change Point Information Table */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <ChangePointTable
            embedded
            rows={rows}
            onChange={(nextRows) => {
              setRows(nextRows);
              setDirty(true);
            }}
            fieldErrors={fieldErrors}
          />
        </section>

        {/* Final Section: Requester Department & PIC Email ID */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-3 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold tracking-tight">
                3. Requester Department &amp; Approval Routing
              </h3>
            </div>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-semibold text-white">
              5-Stage Sequential Chain
            </span>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="field-dept"
                  className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5"
                >
                  Requester&apos;s Department <span className="text-red-600 font-bold">*</span>
                </label>
                <input
                  id="field-dept"
                  type="text"
                  readOnly
                  aria-readonly="true"
                  autoComplete="off"
                  value={departmentDisplayValue}
                  placeholder="Unavailable in authenticated employee profile"
                  className={`w-full h-10 rounded-lg border px-3 text-sm placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-not-allowed focus:outline-none ${
                    fieldErrors['requesterDeptId'] || deptProfileError
                      ? 'border-red-500 bg-red-50 text-red-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                />
                {(fieldErrors['requesterDeptId'] || deptProfileError) && (
                  <p className="text-xs text-red-700 mt-1">
                    {fieldErrors['requesterDeptId'] ?? deptProfileError}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="field-pic-email"
                  className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5"
                >
                  Requester&apos;s PIC Email ID <span className="text-red-600 font-bold">*</span>
                </label>
                <input
                  id="field-pic-email"
                  type="email"
                  readOnly
                  aria-readonly="true"
                  autoComplete="off"
                  value={requesterPicEmail}
                  placeholder="Unavailable in authenticated employee profile"
                  className={`w-full h-10 rounded-lg border px-3 text-sm placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-not-allowed focus:outline-none ${
                    fieldErrors['requesterPicEmail'] || emailProfileError
                      ? 'border-red-500 bg-red-50 text-red-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                />
                {(fieldErrors['requesterPicEmail'] || emailProfileError) && (
                  <p className="text-xs text-red-700 mt-1">
                    {fieldErrors['requesterPicEmail'] ?? emailProfileError}
                  </p>
                )}
              </div>
            </div>

            {selectedDept?.approvalChainPreview && !hasIncompleteMapping ? (
              <div className="p-4 rounded-xl bg-gradient-to-r from-[#eff6ff] via-[#f4f9ff] to-[#ecfdf5]/70 border border-blue-200/80 text-xs text-navy-900 space-y-3">
                <div className="font-bold flex items-center gap-1.5 text-[#0f2b5c]">
                  <GitBranch className="w-4 h-4 text-[#0d9488]" />
                  Sequential Approval Chain for {selectedDept.name}
                </div>
                <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {[
                    {
                      step: 1,
                      role: "Requester's Dept Manager",
                      names: [selectedDept.approvalChainPreview.deptManagerName],
                      policy: 'ANY_ONE' as const
                    },
                    {
                      step: 2,
                      role: "Requester's Dept HOD",
                      names: [selectedDept.approvalChainPreview.deptHodName],
                      policy: 'ANY_ONE' as const
                    },
                    {
                      step: 3,
                      role: 'GPS Dept TL/GL',
                      names:
                        selectedDept.approvalChainPreview.gpsTlGlNames &&
                        selectedDept.approvalChainPreview.gpsTlGlNames.length > 0
                          ? selectedDept.approvalChainPreview.gpsTlGlNames
                          : [selectedDept.approvalChainPreview.gpsTlGlName],
                      policy: selectedDept.approvalChainPreview.stage3Policy ?? 'ANY_ONE'
                    },
                    {
                      step: 4,
                      role: 'GPS Dept DM',
                      names: [selectedDept.approvalChainPreview.gpsDmName],
                      policy: 'ANY_ONE' as const
                    },
                    {
                      step: 5,
                      role: 'GPS Manager/HOD',
                      names:
                        selectedDept.approvalChainPreview.gpsHodNames &&
                        selectedDept.approvalChainPreview.gpsHodNames.length > 0
                          ? selectedDept.approvalChainPreview.gpsHodNames
                          : [selectedDept.approvalChainPreview.gpsHodName],
                      policy: selectedDept.approvalChainPreview.stage5Policy ?? 'ANY_ONE'
                    }
                  ].map((item) => {
                    const hasMultiple = item.names.length > 1;
                    const primaryText = hasMultiple
                      ? `${item.names.length} Eligible (${
                          item.policy === 'ALL_REQUIRED' ? 'All Required' : 'Any 1'
                        })`
                      : item.names[0];
                    const secondaryText = hasMultiple ? item.names.join(', ') : item.role;

                    return (
                      <li
                        key={item.step}
                        title={
                          hasMultiple
                            ? `${item.role} — Eligible: ${item.names.join(', ')}`
                            : `${item.role}: ${item.names[0]}`
                        }
                        className={`bg-white rounded-lg border border-blue-200/80 border-t-2 p-2.5 shadow-sm hover:border-blue-300 transition-colors ${
                          item.step === 5 ? 'border-t-emerald-600' : 'border-t-[#185fa8]'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-bold uppercase tracking-wider ${
                            item.step === 5 ? 'text-emerald-700' : 'text-[#185fa8]'
                          }`}
                        >
                          Stage {item.step}
                        </div>
                        <div className="font-semibold text-navy-900 mt-0.5 truncate">
                          {primaryText}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{secondaryText}</div>
                        {hasMultiple && (
                          <div className="text-[10px] text-slate-400 truncate mt-0.5">
                            {item.role}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : (
              (mappingUnavailableError || fieldErrors['approvalMapping']) && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{fieldErrors['approvalMapping'] ?? mappingUnavailableError}</span>
                </div>
              )
            )}
          </div>
        </section>

        {/* Form Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-white to-[#f4f8fe] px-5 py-3.5 rounded-xl border border-blue-200/90 shadow-[0_3px_12px_-4px_rgba(10,35,75,0.08)]">
          <button
            type="button"
            onClick={() => handleNavigateSafely('/my-requests')}
            className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 hover:border-slate-400 text-xs sm:text-sm font-semibold text-slate-700 shadow-sm transition-all duration-150"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft || submitting}
              className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg border border-blue-300 bg-[#f0f6fd] hover:bg-[#e2eefb] hover:border-blue-400 text-[#0f4c81] text-xs sm:text-sm font-semibold shadow-sm transition-all duration-150 disabled:opacity-50"
            >
              <Save className="w-4 h-4 shrink-0" />
              {savingDraft ? 'Saving Draft...' : 'Save as Draft'}
            </button>

            <button
              type="submit"
              disabled={savingDraft || submitting}
              className="h-9 inline-flex items-center gap-1.5 px-5 rounded-lg bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] hover:from-[#0d3f6b] hover:via-[#12548f] hover:to-[#0b7c72] text-white text-xs sm:text-sm font-semibold shadow-sm hover:shadow transition-all duration-150 disabled:opacity-50"
            >
              <Send className="w-4 h-4 shrink-0" />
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
