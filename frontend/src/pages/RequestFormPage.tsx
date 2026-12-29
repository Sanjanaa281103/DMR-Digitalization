import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  Send,
  AlertCircle,
  CheckCircle2,
  GitBranch,
  FileText,
  Loader2,
  Lock,
  X
} from 'lucide-react';
import { ChangePointTable } from '../components/ChangePointTable';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmployeeApproverCombobox } from '../components/EmployeeApproverCombobox';
import { SpecificationChangeFields } from '../components/SpecificationChangeFields';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../services/apiClient';
import {
  createManagedDropdownOption,
  deleteManagedDropdownOption,
  getCachedDropdownOptions,
  getCachedEmployees
} from '../services/referenceCatalogCache';
import {
  ChangePointRow,
  ChangeRequest,
  Department,
  DirectoryEmployeeOption,
  DropdownOption,
  LINE_OPTIONS,
  LOCATION_DIVISIONS,
  ManagedDropdownFieldKey,
  normalizeDropdownKey
} from '../types';
import { validateRequestFields } from '../utils/requestValidation';

function createEmptyRow(): ChangePointRow {
  return {
    slNo: 1,
    gpsPartNumber: '',
    itemDescriptionSpec: '',
    presentValue: '',
    proposedValue: '',
    remarks: ''
  };
}

function generateIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

export const RequestFormPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const isEditingDraft = Boolean(id);
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, canCreateRequest } = useAuth();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [divisionOptions, setDivisionOptions] = useState<string[]>([...LOCATION_DIVISIONS]);
  const [lineOptions, setLineOptions] = useState<string[]>([...LINE_OPTIONS]);
  const [divisionOptionRecords, setDivisionOptionRecords] = useState<DropdownOption[]>([]);
  const [lineOptionRecords, setLineOptionRecords] = useState<DropdownOption[]>([]);
  const [stageEmployees, setStageEmployees] = useState<
    Record<'1' | '2' | '3_TL' | '3_GL' | '4' | '5', DirectoryEmployeeOption[]>
  >({
    '1': [],
    '2': [],
    '3_TL': [],
    '3_GL': [],
    '4': [],
    '5': []
  });
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [stageApprovers, setStageApprovers] = useState<
    Record<'1' | '2' | '3_TL' | '3_GL' | '4' | '5', string>
  >({
    '1': '',
    '2': '',
    '3_TL': '',
    '3_GL': '',
    '4': '',
    '5': ''
  });
  const [submitAttemptKey, setSubmitAttemptKey] = useState<string>(generateIdempotencyKey);
  const [loadedRequestStatus, setLoadedRequestStatus] = useState<ChangeRequest['status'] | null>(null);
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

  const [rows, setRows] = useState<ChangePointRow[]>([createEmptyRow()]);

  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmLeaveAction, setConfirmLeaveAction] = useState<(() => void) | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const submitLockRef = useRef(false);
  const draftLockRef = useRef(false);
  const errorBannerRef = useRef<HTMLDivElement>(null);

  const scrollToErrorBanner = useCallback(() => {
    requestAnimationFrame(() => {
      errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, []);

  const emptyStageApprovers = (): Record<'1' | '2' | '3_TL' | '3_GL' | '4' | '5', string> => ({
    '1': '',
    '2': '',
    '3_TL': '',
    '3_GL': '',
    '4': '',
    '5': ''
  });

  const resetFormState = useCallback(
    (deptId: string, email: string) => {
      setLoadedRequestStatus(null);
      setRequestType('');
      setLocationDivision('');
      setLine('');
      setOperation('');
      setPurpose('');
      setChangingPoint('');
      setRequesterDeptId(deptId);
      setRequesterPicEmail(email);
      setStageApprovers(emptyStageApprovers());
      setRows([createEmptyRow()]);
    setDirty(false);
    setBannerError(null);
    setBannerSuccess(null);
    setFieldErrors({});
    setConfirmSubmitOpen(false);
    setSubmitAttemptKey(generateIdempotencyKey());
  }, []);

  const isReadOnlyLocked = Boolean(
    id &&
    loadedRequestStatus &&
    loadedRequestStatus !== 'DRAFT' &&
    loadedRequestStatus !== 'RETURNED_FOR_CORRECTION'
  );

  useEffect(() => {
    let active = true;
    setLoadingEmployees(true);
    const effectiveDeptId = requesterDeptId || currentUser?.departmentId?.trim() || '';
    const emptyList = Promise.resolve({ adapter: '', employees: [] as DirectoryEmployeeOption[] });

    Promise.all([
      effectiveDeptId ? getCachedEmployees({ stage: 1, requesterDeptId: effectiveDeptId }) : emptyList,
      effectiveDeptId ? getCachedEmployees({ stage: 2, requesterDeptId: effectiveDeptId }) : emptyList,
      getCachedEmployees({ stage: 3, role: 'TL' }),
      getCachedEmployees({ stage: 3, role: 'GL' }),
      getCachedEmployees({ stage: 4 }),
      getCachedEmployees({ stage: 5 })
    ])
      .then(([s1, s2, s3Tl, s3Gl, s4, s5]) => {
        if (active) {
          setStageEmployees({
            '1': s1.employees,
            '2': s2.employees,
            '3_TL': s3Tl.employees,
            '3_GL': s3Gl.employees,
            '4': s4.employees,
            '5': s5.employees
          });
        }
      })
      .catch(() => {
        if (active) {
          setStageEmployees({ '1': [], '2': [], '3_TL': [], '3_GL': [], '4': [], '5': [] });
        }
      })
      .finally(() => {
        if (active) setLoadingEmployees(false);
      });

    return () => {
      active = false;
    };
  }, [requesterDeptId, currentUser?.departmentId]);

  useEffect(() => {
    let active = true;
    setLoading(true);

    const load = async () => {
      try {
        const authDeptId = currentUser?.departmentId?.trim() ?? '';
        const authEmail = currentUser?.email?.trim() ?? '';

        const [deptRes, reqRes, ddRes] = await Promise.all([
          apiFetch<{ departments: Department[] }>('/departments'),
          id ? apiFetch<{ request: ChangeRequest }>(`/requests/${id}`) : Promise.resolve(null),
          getCachedDropdownOptions().catch(() => null)
        ]);
        if (!active) return;
        setDepartments(deptRes.departments);
        if (ddRes?.options) {
          if (ddRes.options.DIVISION.length > 0) {
            setDivisionOptionRecords(ddRes.options.DIVISION);
            setDivisionOptions(ddRes.options.DIVISION.map((o) => o.value));
          }
          if (ddRes.options.LINE.length > 0) {
            setLineOptionRecords(ddRes.options.LINE);
            setLineOptions(ddRes.options.LINE.map((o) => o.value));
          }
        }

        if (reqRes) {
          const r = reqRes.request;
          setLoadedRequestStatus(r.status);
          setRequestType(r.requestType ?? '');
          setLocationDivision(r.locationDivision ?? '');
          setLine(r.line ?? '');
          setOperation(r.operation ?? '');
          setPurpose(r.purpose ?? '');
          setChangingPoint(r.changingPoint ?? '');
          setRequesterDeptId(authDeptId);
          setRequesterPicEmail(authEmail);
          const initialStages = emptyStageApprovers();
          for (const stage of r.approvalStages ?? []) {
            if (stage.stageNumber === 3 && stage.assignedApprovers && stage.assignedApprovers.length >= 2) {
              initialStages['3_TL'] = stage.assignedApprovers[0].employeeCode;
              initialStages['3_GL'] = stage.assignedApprovers[1].employeeCode;
              continue;
            }
            const key = String(stage.stageNumber) as '1' | '2' | '4' | '5';
            if (
              (key === '1' || key === '2' || key === '4' || key === '5') &&
              stage.assignedApprovers &&
              stage.assignedApprovers.length === 1
            ) {
              initialStages[key] = stage.assignedApprovers[0].employeeCode;
            }
          }
          setStageApprovers(initialStages);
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
              : [createEmptyRow()]
          );
          const draftSaved = Boolean((location.state as { draftSaved?: boolean } | null)?.draftSaved);
          setDirty(false);
          setBannerError(null);
          setBannerSuccess(draftSaved ? 'Draft saved successfully.' : null);
          if (draftSaved) {
            navigate(location.pathname, { replace: true, state: null });
          }
          setFieldErrors({});
          setSubmitAttemptKey(generateIdempotencyKey());
        } else {
          resetFormState(authDeptId, authEmail);
        }
      } catch (err) {
        if (active) {
          setBannerError(err instanceof Error ? err.message : 'Failed to load form data');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [id, currentUser?.departmentId, currentUser?.email, resetFormState]);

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

  const buildPayload = () => {
    const selectedApprovers = Object.fromEntries(
      Object.entries(stageApprovers)
        .map(([k, v]) => [k, v.trim()])
        .filter(([, v]) => v.length > 0)
    );
    return {
      requestType: requestType || null,
      locationDivision: locationDivision || null,
      line: line || null,
      operation: operation || null,
      purpose: purpose || null,
      purposeOtherDetail: null,
      changingPoint: changingPoint || null,
      requesterDeptId,
      requesterPicEmail,
      stageApprovers: Object.keys(selectedApprovers).length > 0 ? selectedApprovers : undefined,
      items: rows.map((r) => ({
        gpsPartNumber: r.gpsPartNumber,
        itemDescriptionSpec: r.itemDescriptionSpec,
        presentValue: r.presentValue,
        proposedValue: r.proposedValue,
        remarks: r.remarks || null
      }))
    };
  };

  const validateBeforeSubmitClient = (): Record<string, string> => {
    const errs = validateRequestFields(
      {
        requestType,
        locationDivision,
        line,
        operation,
        purpose,
        changingPoint
      },
      rows
    );
    if (deptProfileError) {
      errs['requesterDeptId'] = deptProfileError;
    }
    if (emailProfileError) {
      errs['requesterPicEmail'] = emailProfileError;
    }
    if (!stageApprovers['1'].trim()) {
      errs['stageApprovers.1'] = 'Please select a Stage 1 approver before submitting.';
    }
    const hasTl = Boolean(stageApprovers['3_TL'].trim());
    const hasGl = Boolean(stageApprovers['3_GL'].trim());
    if (hasTl && !hasGl) {
      errs['stageApprovers.3_GL'] = 'Select an eligible GPS GL for Stage 3.';
    } else if (!hasTl && hasGl) {
      errs['stageApprovers.3_TL'] = 'Select an eligible GPS TL for Stage 3.';
    } else if (hasTl && hasGl && stageApprovers['3_TL'].trim() === stageApprovers['3_GL'].trim()) {
      errs['stageApprovers.3_GL'] = 'GPS TL and GPS GL must be two different employees.';
    }
    return errs;
  };

  const handleSaveDraft = async () => {
    if (draftLockRef.current || savingDraft || submitting || isReadOnlyLocked) return;
    draftLockRef.current = true;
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
      setLoadedRequestStatus(saved.status);
      setDirty(false);
      setBannerSuccess('Draft saved successfully.');
      if (!id) {
        navigate(`/requests/${saved.id}/edit`, { replace: true, state: { draftSaved: true } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setBannerError(err instanceof Error ? err.message : 'Failed to save draft');
      scrollToErrorBanner();
    } finally {
      draftLockRef.current = false;
      setSavingDraft(false);
    }
  };

  const handleOpenSubmitConfirm = () => {
    if (isReadOnlyLocked || submitting || submitLockRef.current) return;
    setBannerError(null);
    setBannerSuccess(null);
    const clientErrors = validateBeforeSubmitClient();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setBannerError('Please resolve the highlighted mandatory and validation errors before submitting.');
      scrollToErrorBanner();
      return;
    }
    setFieldErrors({});
    setConfirmSubmitOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (submitLockRef.current || submitting || isReadOnlyLocked) return;
    submitLockRef.current = true;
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
      const authDeptId = currentUser?.departmentId?.trim() ?? '';
      const authEmail = currentUser?.email?.trim() ?? '';
      resetFormState(authDeptId, authEmail);
      navigate(`/requests/${res.request.id}`, {
        replace: true,
        state: { justSubmitted: true }
      });
    } catch (err) {
      setConfirmSubmitOpen(false);
      setSubmitAttemptKey(generateIdempotencyKey());
      if (err instanceof ApiError && err.code === 'DUPLICATE_SUBMISSION' && id) {
        apiFetch<{ request: ChangeRequest }>(`/requests/${id}`)
          .then((latest) => setLoadedRequestStatus(latest.request.status))
          .catch(() => undefined);
      }
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setBannerError(err instanceof Error ? err.message : 'Submission failed');
      scrollToErrorBanner();
    } finally {
      submitLockRef.current = false;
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
                  ? loadedRequestStatus === 'DRAFT'
                    ? 'Edit Draft Change Request'
                    : 'Edit Change Request'
                  : 'Create GPS Part Specification Change Request'}
              </h2>
            </div>
          </div>
          {isEditingDraft && loadedRequestStatus === 'DRAFT' && (
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
              Draft — Editable
            </span>
          )}
        </div>
      </div>

      {isReadOnlyLocked && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 shadow-[0_1px_4px_rgba(10,22,45,0.05)]"
        >
          <div className="flex items-start gap-2.5">
            <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                {loadedRequestStatus === 'IN_APPROVAL'
                  ? 'This request is already under approval (IN_APPROVAL).'
                  : `This request is in status "${loadedRequestStatus}".`}
              </div>
              <p className="text-xs text-amber-800 mt-0.5">
                Editing and resubmission are disabled for requests that have already been submitted.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {id && (
              <Link
                to={`/requests/${id}`}
                className="h-8 inline-flex items-center px-3 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35)] hover:shadow transition-all duration-150"
              >
                View Request Details
              </Link>
            )}
            <Link
              to="/my-requests"
              className="h-8 inline-flex items-center px-3 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 text-xs font-semibold transition-colors"
            >
              My Requests
            </Link>
          </div>
        </div>
      )}

      {bannerError && (
        <div
          ref={errorBannerRef}
          role="alert"
          className="flex items-start justify-between gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 shadow-[0_1px_4px_rgba(10,22,45,0.05)]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <span>{bannerError}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            aria-label="Dismiss error"
            className="text-red-700 hover:text-red-900 p-0.5 rounded transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-medium text-emerald-900 shadow-[0_1px_4px_rgba(10,22,45,0.05)]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerSuccess(null)}
            aria-label="Dismiss notice"
            className="text-emerald-700 hover:text-emerald-950 p-0.5 rounded transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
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
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">
                1. Specification Change Information
              </h3>
            </div>
          </div>

          <SpecificationChangeFields
            values={{
              requestType,
              locationDivision,
              line,
              operation,
              purpose,
              changingPoint
            }}
            onChange={(patch) => {
              if (isReadOnlyLocked) return;
              if (patch.requestType !== undefined) setRequestType(patch.requestType);
              if (patch.locationDivision !== undefined) {
                setLocationDivision(patch.locationDivision);
              }
              if (patch.line !== undefined) setLine(patch.line);
              if (patch.operation !== undefined) setOperation(patch.operation);
              if (patch.purpose !== undefined) setPurpose(patch.purpose);
              if (patch.changingPoint !== undefined) setChangingPoint(patch.changingPoint);
              setDirty(true);
            }}
            fieldErrors={fieldErrors}
            disabled={isReadOnlyLocked}
            divisionOptions={divisionOptions}
            lineOptions={lineOptions}
            divisionOptionRecords={divisionOptionRecords}
            lineOptionRecords={lineOptionRecords}
            currentUserId={currentUser?.id ?? null}
            isAdmin={currentUser?.systemRole === 'ADMIN'}
            canAddDropdownOptions={canCreateRequest || currentUser?.systemRole === 'ADMIN'}
            onAddDropdownOption={async (fieldKey: ManagedDropdownFieldKey, value: string) => {
              const created = await createManagedDropdownOption(fieldKey, value);
              if (fieldKey === 'DIVISION') {
                setDivisionOptionRecords((prev) =>
                  prev.some((o) => o.id === created.id || o.value.toUpperCase() === created.value.toUpperCase())
                    ? prev.map((o) => (o.value.toUpperCase() === created.value.toUpperCase() ? created : o))
                    : [...prev, created]
                );
                setDivisionOptions((prev) =>
                  prev.some((o) => o.toUpperCase() === created.value.toUpperCase())
                    ? prev
                    : [...prev, created.value]
                );
              } else {
                setLineOptionRecords((prev) =>
                  prev.some((o) => o.id === created.id || o.value.toUpperCase() === created.value.toUpperCase())
                    ? prev.map((o) => (o.value.toUpperCase() === created.value.toUpperCase() ? created : o))
                    : [...prev, created]
                );
                setLineOptions((prev) =>
                  prev.some((o) => o.toUpperCase() === created.value.toUpperCase())
                    ? prev
                    : [...prev, created.value]
                );
              }
              return created.value;
            }}
            onDeleteDropdownOption={async (opt) => {
              await deleteManagedDropdownOption(opt.id);
              const optKey = normalizeDropdownKey(opt.value);
              if (opt.fieldKey === 'DIVISION') {
                setDivisionOptionRecords((prev) => prev.filter((o) => o.id !== opt.id));
                setDivisionOptions((prev) =>
                  prev.filter((v) => normalizeDropdownKey(v) !== optKey)
                );
                if (normalizeDropdownKey(locationDivision) === optKey) {
                  setLocationDivision('');
                }
              } else {
                setLineOptionRecords((prev) => prev.filter((o) => o.id !== opt.id));
                setLineOptions((prev) =>
                  prev.filter((v) => normalizeDropdownKey(v) !== optKey)
                );
                if (normalizeDropdownKey(line) === optKey) {
                  setLine('');
                }
              }
            }}
          />
        </section>

        {/* Change Point Information Table */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <ChangePointTable
            embedded
            readOnly={isReadOnlyLocked}
            rows={rows}
            onChange={(nextRows) => {
              if (isReadOnlyLocked) return;
              setRows(nextRows);
              setDirty(true);
            }}
            fieldErrors={fieldErrors}
          />
        </section>

        {/* Final Section: Requester Department & PIC Email ID */}
        <section className="bg-white rounded-xl border border-blue-200/90 shadow-[0_4px_16px_-4px_rgba(10,35,75,0.08)] overflow-hidden">
          <div className="px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <GitBranch className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">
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
                  className={`w-full h-10 rounded-lg border px-3 text-sm placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-not-allowed focus:outline-none ${fieldErrors['requesterDeptId'] || deptProfileError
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
                  className={`w-full h-10 rounded-lg border px-3 text-sm placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-not-allowed focus:outline-none ${fieldErrors['requesterPicEmail'] || emailProfileError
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

            {selectedDept ? (
              <div className="p-4 rounded-xl bg-gradient-to-r from-[#eff6ff] via-[#f4f9ff] to-[#ecfdf5]/70 border border-blue-200/80 text-xs text-navy-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-1.5 text-[#0f2b5c]">
                    <GitBranch className="w-4 h-4 text-[#0d9488]" />
                    Sequential Approval Chain for {selectedDept.name}
                  </div>
                  <span className="text-[11px] text-slate-600">
                    Search by Employee Name or ID (Stage 1 required; Stage 3 requires both GPS TL &amp; GL).
                  </span>
                </div>
                <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
                  {(
                    [
                      { step: 1, key: '1' as const, role: "Requester's Dept Manager", required: true },
                      { step: 2, key: '2' as const, role: "Requester's Dept HOD", required: false },
                      { step: 3, key: '3_TL' as const, role: 'GPS Dept TL & GL', required: false },
                      { step: 4, key: '4' as const, role: 'GPS Dept DM', required: false },
                      { step: 5, key: '5' as const, role: 'GPS Manager/HOD', required: false }
                    ] as const
                  ).map((item) => {
                    if (item.step === 3) {
                      const errTl = fieldErrors['stageApprovers.3_TL'];
                      const errGl = fieldErrors['stageApprovers.3_GL'];
                      return (
                        <li
                          key={item.step}
                          className="bg-white rounded-lg border border-blue-200/80 border-t-2 border-t-[#185fa8] p-2.5 shadow-sm hover:border-blue-300 transition-colors flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#185fa8]">
                              Stage 3 (Dual)
                            </span>
                          </div>
                          <div className="text-[11px] font-medium text-slate-600 truncate">
                            {item.role}
                          </div>
                          <div className="space-y-1.5">
                            <div>
                              <span className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                GPS TL
                              </span>
                              <EmployeeApproverCombobox
                                id="stage-3-tl-approver"
                                ariaLabel="Stage 3 GPS TL approver"
                                value={stageApprovers['3_TL']}
                                employees={stageEmployees['3_TL']}
                                loadingEmployees={loadingEmployees}
                                disabled={isReadOnlyLocked}
                                allowClear
                                hasError={Boolean(errTl)}
                                placeholder="Search GPS TL..."
                                onSelect={(code) => {
                                  setStageApprovers((prev) => ({ ...prev, '3_TL': code }));
                                  setDirty(true);
                                  if (fieldErrors['stageApprovers.3_TL']) {
                                    setFieldErrors((prev) => {
                                      const next = { ...prev };
                                      delete next['stageApprovers.3_TL'];
                                      return next;
                                    });
                                  }
                                }}
                              />
                              {errTl && <p className="text-[11px] text-red-700 mt-0.5">{errTl}</p>}
                            </div>
                            <div>
                              <span className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                GPS GL
                              </span>
                              <EmployeeApproverCombobox
                                id="stage-3-gl-approver"
                                ariaLabel="Stage 3 GPS GL approver"
                                value={stageApprovers['3_GL']}
                                employees={stageEmployees['3_GL']}
                                loadingEmployees={loadingEmployees}
                                disabled={isReadOnlyLocked}
                                allowClear
                                hasError={Boolean(errGl)}
                                placeholder="Search GPS GL..."
                                onSelect={(code) => {
                                  setStageApprovers((prev) => ({ ...prev, '3_GL': code }));
                                  setDirty(true);
                                  if (fieldErrors['stageApprovers.3_GL']) {
                                    setFieldErrors((prev) => {
                                      const next = { ...prev };
                                      delete next['stageApprovers.3_GL'];
                                      return next;
                                    });
                                  }
                                }}
                              />
                              {errGl && <p className="text-[11px] text-red-700 mt-0.5">{errGl}</p>}
                            </div>
                          </div>
                        </li>
                      );
                    }

                    const errMsg = fieldErrors[`stageApprovers.${item.key}`];
                    return (
                      <li
                        key={item.step}
                        className={`bg-white rounded-lg border border-blue-200/80 border-t-2 p-2.5 shadow-sm hover:border-blue-300 transition-colors flex flex-col gap-1.5 ${
                          item.step === 5 ? 'border-t-emerald-600' : 'border-t-[#185fa8]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider ${
                              item.step === 5 ? 'text-emerald-700' : 'text-[#185fa8]'
                            }`}
                          >
                            Stage {item.step}
                            {item.required && <span className="text-red-600 ml-0.5">*</span>}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-slate-600 truncate">
                          {item.role}
                        </div>
                        <EmployeeApproverCombobox
                          id={`stage-${item.step}-approver`}
                          ariaLabel={`Stage ${item.step} (${item.role}) approver`}
                          value={stageApprovers[item.key]}
                          employees={stageEmployees[item.key]}
                          loadingEmployees={loadingEmployees}
                          disabled={isReadOnlyLocked}
                          allowClear={!item.required}
                          hasError={Boolean(errMsg)}
                          placeholder="Search name or ID..."
                          onSelect={(code) => {
                            setStageApprovers((prev) => ({ ...prev, [item.key]: code }));
                            setDirty(true);
                            if (fieldErrors[`stageApprovers.${item.key}`]) {
                              setFieldErrors((prev) => {
                                const next = { ...prev };
                                delete next[`stageApprovers.${item.key}`];
                                return next;
                              });
                            }
                          }}
                        />
                        {errMsg && <p className="text-[11px] text-red-700">{errMsg}</p>}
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
            {bannerError && Object.keys(fieldErrors).length > 0 && (
              <span className="text-xs font-medium text-red-700">
                Please resolve the highlighted required fields above.
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft || submitting || isReadOnlyLocked}
              className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg border border-blue-300 bg-[#f0f6fd] hover:bg-[#e2eefb] hover:border-blue-400 text-[#0f4c81] text-xs sm:text-sm font-semibold shadow-sm transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {savingDraft ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <Save className="w-4 h-4 shrink-0" />
              )}
              {savingDraft ? 'Saving Draft...' : 'Save as Draft'}
            </button>

            <button
              type="submit"
              disabled={savingDraft || submitting || isReadOnlyLocked}
              className="h-9 inline-flex items-center gap-1.5 px-5 rounded-lg bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] hover:from-[#0d3f6b] hover:via-[#12548f] hover:to-[#0b7c72] text-white text-xs sm:text-sm font-semibold shadow-sm hover:shadow transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <Send className="w-4 h-4 shrink-0" />
              )}
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </div>
      </form>

      {/* Final Submission Confirmation Modal */}
      <ConfirmModal
        open={confirmSubmitOpen}
        title="Confirm Change Request Submission"
        description="Upon submission, the request will be sent to the Department Manager for the first-level approval."
        confirmLabel="Confirm & Submit"
        loading={submitting}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmSubmitOpen(false)}
      >
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1.5 text-slate-700">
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
