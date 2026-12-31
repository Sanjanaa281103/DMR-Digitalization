import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  ENABLE_TEST_STAGE_APPROVER_23790,
  findRealTestStageApprover,
  normalizeEmployeeIdForMatch,
  TEST_STAGE_APPROVER_EMPLOYEE_ID,
  withResolvedTestStageApprover
} from '../utils/testStageApprover';

type StageApproverSlotKey = '1' | '2' | '3_TL' | '3_GL' | '4' | '5';

const APPROVAL_STAGE_CARDS: ReadonlyArray<{
  id: string;
  key: StageApproverSlotKey;
  stageLabel: string;
  roleTitle: string;
  ariaLabel: string;
  placeholder: string;
  required: boolean;
}> = [
  {
    id: 'stage-1-approver',
    key: '1',
    stageLabel: 'Stage 1',
    roleTitle: 'User Manager',
    ariaLabel: 'Stage 1 – User Manager',
    placeholder: 'Enter name',
    required: true
  },
  {
    id: 'stage-2-approver',
    key: '2',
    stageLabel: 'Stage 2',
    roleTitle: 'User HOD',
    ariaLabel: 'Stage 2 – User HOD',
    placeholder: 'Enter name',
    required: false
  },
  {
    id: 'stage-3-tl-approver',
    key: '3_TL',
    stageLabel: 'Stage 3A',
    roleTitle: 'GPS TL',
    ariaLabel: 'Stage 3A – GPS TL',
    placeholder: 'Enter name',
    required: false
  },
  {
    id: 'stage-3-gl-approver',
    key: '3_GL',
    stageLabel: 'Stage 3B',
    roleTitle: 'GPS GL',
    ariaLabel: 'Stage 3B – GPS GL',
    placeholder: 'Enter name',
    required: false
  },
  {
    id: 'stage-4-approver',
    key: '4',
    stageLabel: 'Stage 4',
    roleTitle: 'GPS Deputy Manager (DM)',
    ariaLabel: 'Stage 4 – GPS Deputy Manager (DM)',
    placeholder: 'Enter name',
    required: false
  },
  {
    id: 'stage-5-approver',
    key: '5',
    stageLabel: 'Stage 5',
    roleTitle: 'GPS Manager/HOD',
    ariaLabel: 'Stage 5 – GPS Manager/HOD',
    placeholder: 'Enter name',
    required: false
  }
];

function normalizeApproverCompareCode(value: string): string {
  const upper = value.trim().toUpperCase();
  if (!upper) return '';
  if (/^\d+$/.test(upper)) return upper.replace(/^0+/, '') || '0';
  const eMatch = /^E(\d+)$/.exec(upper);
  return eMatch ? eMatch[1].replace(/^0+/, '') || '0' : upper;
}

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
  const [loadingDeptEmployees, setLoadingDeptEmployees] = useState(false);
  const [loadingGlobalEmployees, setLoadingGlobalEmployees] = useState(false);
  const [resolvedTestApprover, setResolvedTestApprover] =
    useState<DirectoryEmployeeOption | null>(null);
  const [testApproverAdapter, setTestApproverAdapter] = useState<string>('');
  const [testApproverStatus, setTestApproverStatus] = useState<
    'idle' | 'loading' | 'found' | 'not_found' | 'error'
  >('idle');
  const loadingEmployees =
    loadingDeptEmployees || loadingGlobalEmployees || testApproverStatus === 'loading';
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
  const [stageApproverDetails, setStageApproverDetails] = useState<
    Partial<Record<StageApproverSlotKey, DirectoryEmployeeOption>>
  >({});
  const canBypassEligibility = Boolean(currentUser?.canBypassEligibility);
  const devEmployeeCode = currentUser?.employeeCode?.trim() ?? '';
  const [submitAttemptKey, setSubmitAttemptKey] = useState<string>(generateIdempotencyKey);
  const [loadedRequestStatus, setLoadedRequestStatus] = useState<ChangeRequest['status'] | null>(null);
  const [requestType, setRequestType] = useState<string>('');
  const [locationDivision, setLocationDivision] = useState<string>('');
  const [line, setLine] = useState<string>('');
  const [operation, setOperation] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [purposeOtherDetail, setPurposeOtherDetail] = useState<string>('');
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
      setPurposeOtherDetail('');
      setChangingPoint('');
      setRequesterDeptId(deptId);
      setRequesterPicEmail(email);
      setStageApprovers(emptyStageApprovers());
      setStageApproverDetails({});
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

  // Temporary testing lookup: fetches only the logged-in non-production developer's real record
  // so each stage keeps its normal eligible approvers plus the developer's own entry.
  useEffect(() => {
    if (!ENABLE_TEST_STAGE_APPROVER_23790 || !canBypassEligibility || !devEmployeeCode) {
      setResolvedTestApprover(null);
      setTestApproverStatus('idle');
      return;
    }
    let active = true;
    setTestApproverStatus('loading');
    getCachedEmployees({ query: devEmployeeCode })
      .then((res) => {
        if (!active) return;
        setTestApproverAdapter(res.adapter || '');
        const matched = findRealTestStageApprover(res.employees, devEmployeeCode);
        setResolvedTestApprover(matched);
        setTestApproverStatus(matched ? 'found' : 'not_found');
      })
      .catch(() => {
        if (!active) return;
        setResolvedTestApprover(null);
        setTestApproverStatus('error');
      });

    return () => {
      active = false;
    };
  }, [canBypassEligibility, devEmployeeCode]);

  // Department-scoped approver options (Stages 1 & 2 refresh when requesterDeptId changes)
  useEffect(() => {
    let active = true;
    setLoadingDeptEmployees(true);
    const effectiveDeptId = requesterDeptId || currentUser?.departmentId?.trim() || '';
    const emptyList = Promise.resolve({ adapter: '', employees: [] as DirectoryEmployeeOption[] });

    const s1Req = effectiveDeptId
      ? getCachedEmployees({ stage: 1, requesterDeptId: effectiveDeptId })
      : emptyList;
    const s2Req = effectiveDeptId
      ? getCachedEmployees({ stage: 2, requesterDeptId: effectiveDeptId })
      : emptyList;

    Promise.all([s1Req, s2Req])
      .then(([s1, s2]) => {
        if (active) {
          setStageEmployees((prev) => ({
            ...prev,
            '1': s1.employees,
            '2': s2.employees
          }));
        }
      })
      .catch(() => {
        if (active) {
          setStageEmployees((prev) => ({
            ...prev,
            '1': [],
            '2': []
          }));
        }
      })
      .finally(() => {
        if (active) setLoadingDeptEmployees(false);
      });

    return () => {
      active = false;
    };
  }, [requesterDeptId, currentUser?.departmentId]);

  // Department-independent GPS approver options (Stages 3A, 3B, 4, and 5 load once)
  useEffect(() => {
    let active = true;
    setLoadingGlobalEmployees(true);

    Promise.all([
      getCachedEmployees({ stage: 3, role: 'TL' }),
      getCachedEmployees({ stage: 3, role: 'GL' }),
      getCachedEmployees({ stage: 4 }),
      getCachedEmployees({ stage: 5 })
    ])
      .then(([s3Tl, s3Gl, s4, s5]) => {
        if (active) {
          setStageEmployees((prev) => ({
            ...prev,
            '3_TL': s3Tl.employees,
            '3_GL': s3Gl.employees,
            '4': s4.employees,
            '5': s5.employees
          }));
        }
      })
      .catch(() => {
        if (active) {
          setStageEmployees((prev) => ({
            ...prev,
            '3_TL': [],
            '3_GL': [],
            '4': [],
            '5': []
          }));
        }
      })
      .finally(() => {
        if (active) setLoadingGlobalEmployees(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const effectiveStageEmployees = useMemo<
    Record<StageApproverSlotKey, DirectoryEmployeeOption[]>
  >(
    () => ({
      '1': withResolvedTestStageApprover(stageEmployees['1'], resolvedTestApprover),
      '2': withResolvedTestStageApprover(stageEmployees['2'], resolvedTestApprover),
      '3_TL': withResolvedTestStageApprover(stageEmployees['3_TL'], resolvedTestApprover),
      '3_GL': withResolvedTestStageApprover(stageEmployees['3_GL'], resolvedTestApprover),
      '4': withResolvedTestStageApprover(stageEmployees['4'], resolvedTestApprover),
      '5': withResolvedTestStageApprover(stageEmployees['5'], resolvedTestApprover)
    }),
    [stageEmployees, resolvedTestApprover]
  );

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
          setPurposeOtherDetail(r.purposeOtherDetail ?? '');
          setChangingPoint(r.changingPoint ?? '');
          setRequesterDeptId(authDeptId);
          setRequesterPicEmail(authEmail);
          const initialStages = emptyStageApprovers();
          for (const stage of r.approvalStages ?? []) {
            if (stage.stageNumber === 3 && stage.assignedApprovers) {
              if (stage.assignedApprovers.length >= 2) {
                initialStages['3_TL'] = stage.assignedApprovers[0].employeeCode;
                initialStages['3_GL'] = stage.assignedApprovers[1].employeeCode;
                continue;
              }
              if (canBypassEligibility && stage.assignedApprovers.length === 1) {
                initialStages['3_TL'] = stage.assignedApprovers[0].employeeCode;
                initialStages['3_GL'] = stage.assignedApprovers[0].employeeCode;
                continue;
              }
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
      purposeOtherDetail:
        purpose.trim() === 'Other' ? purposeOtherDetail.trim() || null : null,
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
      errs['stageApprovers.3_GL'] = 'Select an eligible GPS GL for Stage 3B.';
    } else if (!hasTl && hasGl) {
      errs['stageApprovers.3_TL'] = 'Select an eligible GPS TL for Stage 3A.';
    } else if (
      !canBypassEligibility &&
      hasTl &&
      hasGl &&
      normalizeApproverCompareCode(stageApprovers['3_TL']) ===
        normalizeApproverCompareCode(stageApprovers['3_GL'])
    ) {
      errs['stageApprovers.3_GL'] = 'GPS TL (Stage 3A) and GPS GL (Stage 3B) must be two different employees.';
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
              purposeOtherDetail,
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
              if (patch.purpose !== undefined) {
                setPurpose(patch.purpose);
                if (patch.purpose.trim() !== 'Other') {
                  setPurposeOtherDetail('');
                }
              }
              if (patch.purposeOtherDetail !== undefined) {
                setPurposeOtherDetail(patch.purposeOtherDetail);
              }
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
              <div className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-r from-[#eff6ff] via-[#f4f9ff] to-[#ecfdf5]/70 border border-blue-200/80 text-xs text-navy-900 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-1.5 text-[#0f2b5c]">
                    <GitBranch className="w-4 h-4 text-[#0d9488]" />
                    Sequential Approval Chain for {selectedDept.name}
                  </div>
                </div>
                {import.meta.env.DEV &&
                  ENABLE_TEST_STAGE_APPROVER_23790 &&
                  canBypassEligibility &&
                  (testApproverStatus === 'not_found' || testApproverStatus === 'error') && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2"
                    >
                      <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        {testApproverStatus === 'error'
                          ? `Unable to look up developer employee ${devEmployeeCode || TEST_STAGE_APPROVER_EMPLOYEE_ID} from the configured Employee Directory API. No dummy employee details are shown.`
                          : `Employee ${devEmployeeCode || TEST_STAGE_APPROVER_EMPLOYEE_ID} was not returned by the configured Employee Directory source${
                              testApproverAdapter ? ` (${testApproverAdapter})` : ''
                            }. No dummy employee details are shown.`}
                      </span>
                    </div>
                  )}
                <div className="overflow-x-auto pb-0.5">
                  <ol className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 items-stretch min-w-0 lg:min-w-[840px]">
                    {APPROVAL_STAGE_CARDS.map((item) => {
                      const errMsg = fieldErrors[`stageApprovers.${item.key}`];
                      const optionsForStage = effectiveStageEmployees[item.key];
                      const selectedCode = stageApprovers[item.key];
                      const selectedOption = selectedCode.trim()
                        ? stageApproverDetails[item.key] ??
                          optionsForStage.find(
                            (emp) =>
                              normalizeEmployeeIdForMatch(emp.employeeCode) ===
                              normalizeEmployeeIdForMatch(selectedCode)
                          )
                        : undefined;
                      const selectedDesignation = selectedOption
                        ? selectedOption.designationDisplay ?? selectedOption.designation
                        : '';
                      return (
                        <li
                          key={item.key}
                          className={`h-full min-w-0 bg-white rounded-xl border border-blue-200/90 border-t-2 p-2 shadow-[0_1px_4px_rgba(15,39,68,0.06)] hover:border-blue-300 transition-colors flex flex-col gap-2 ${
                            errMsg ? 'border-red-300 border-t-red-500' : 'border-t-[#185fa8]'
                          }`}
                        >
                          <div className="min-h-[2.4rem] text-[11px] font-bold leading-snug text-[#0b1f44] space-y-1">
                            <span className="text-[#185fa8] block">{item.stageLabel}</span>
                            <span className="block">{item.roleTitle}</span>
                          </div>
                          <div className="space-y-1">
                            <EmployeeApproverCombobox
                              id={item.id}
                              ariaLabel={item.ariaLabel}
                              value={selectedCode}
                              employees={optionsForStage}
                              loadingEmployees={loadingEmployees}
                              disabled={isReadOnlyLocked}
                              allowClear={!item.required}
                              hasError={Boolean(errMsg)}
                              placeholder={item.placeholder}
                              pinEmployeeCode={
                                canBypassEligibility ? currentUser?.employeeCode : undefined
                              }
                              onSelect={(code) => {
                                setStageApprovers((prev) => ({ ...prev, [item.key]: code }));
                                if (!code) {
                                  setStageApproverDetails((prev) => {
                                    const next = { ...prev };
                                    delete next[item.key];
                                    return next;
                                  });
                                }
                                setDirty(true);
                                if (
                                  fieldErrors[`stageApprovers.${item.key}`] ||
                                  ((item.key === '3_TL' || item.key === '3_GL') &&
                                    (fieldErrors['stageApprovers.3_TL'] ||
                                      fieldErrors['stageApprovers.3_GL']))
                                ) {
                                  setFieldErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[`stageApprovers.${item.key}`];
                                    if (item.key === '3_TL' || item.key === '3_GL') {
                                      delete next['stageApprovers.3_TL'];
                                      delete next['stageApprovers.3_GL'];
                                    }
                                    return next;
                                  });
                                }
                              }}
                              onSelectEmployee={(emp) => {
                                setStageApproverDetails((prev) => {
                                  if (!emp) {
                                    const next = { ...prev };
                                    delete next[item.key];
                                    return next;
                                  }
                                  return { ...prev, [item.key]: emp };
                                });
                              }}
                            />
                            {selectedOption && (
                              <div className="pt-0.5 space-y-0.5 leading-tight">
                                <div
                                  className="text-[10px] font-medium text-slate-600 truncate"
                                  title={selectedDesignation}
                                >
                                  {selectedDesignation}
                                </div>
                                <div
                                  className="text-[10px] text-slate-500 truncate"
                                  title={selectedOption.email}
                                >
                                  {selectedOption.email}
                                </div>
                              </div>
                            )}
                            {errMsg && <p className="text-[11px] text-red-700">{errMsg}</p>}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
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
