import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Info, Loader2, Trash2, X } from 'lucide-react';
import {
  DropdownOption,
  formatRequestTypeLabel,
  isDefaultDropdownOption,
  LINE_OPTIONS,
  LOCATION_DIVISIONS,
  ManagedDropdownFieldKey,
  REQUEST_TYPES
} from '../types';
import { RequestEditableFields } from '../utils/requestValidation';

const ADD_NEW_SENTINEL = '__ADD_NEW_OPTION__';

function normalizeOptionLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function normalizeOptionKey(raw: string): string {
  return normalizeOptionLabel(raw).toUpperCase();
}

interface SpecificationChangeFieldsProps {
  values: RequestEditableFields;
  onChange: (patch: Partial<RequestEditableFields>) => void;
  fieldErrors?: Record<string, string>;
  changeNo?: string | null;
  showChangeNoCard?: boolean;
  disabled?: boolean;
  divisionOptions?: string[];
  lineOptions?: string[];
  divisionOptionRecords?: DropdownOption[];
  lineOptionRecords?: DropdownOption[];
  currentUserId?: string | null;
  isAdmin?: boolean;
  canAddDropdownOptions?: boolean;
  onAddDropdownOption?: (
    fieldKey: ManagedDropdownFieldKey,
    value: string
  ) => Promise<string>;
  onDeleteDropdownOption?: (option: DropdownOption) => Promise<void>;
}

function mergeWithCurrentValue(options: readonly string[], current: string): string[] {
  const trimmed = normalizeOptionLabel(current);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const opt of options) {
    const clean = normalizeOptionLabel(opt);
    if (!clean) continue;
    const key = clean.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  if (trimmed && !seen.has(trimmed.toUpperCase())) {
    result.push(trimmed);
  }
  return result;
}

interface ManagedDropdownSelectProps {
  id: string;
  label: string;
  emptyOptionLabel: string;
  addNewOptionLabel: string;
  inputPlaceholder: string;
  inputAriaLabel: string;
  cancelAriaLabel: string;
  value: string;
  options: string[];
  deletableOptions: DropdownOption[];
  fieldError?: string;
  canManage: boolean;
  isAdding: boolean;
  newOptionInput: string;
  addError: string | null;
  savingOption: boolean;
  deletingOptionId: string | null;
  inputBaseClasses: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSelectValue: (value: string) => void;
  onOpenAddBox: () => void;
  onCloseAddBox: () => void;
  onInputChange: (value: string) => void;
  onSaveNewOption: () => void;
  onDeleteCustomOption: (option: DropdownOption) => void;
}

const ManagedDropdownSelect: React.FC<ManagedDropdownSelectProps> = ({
  id,
  label,
  emptyOptionLabel,
  addNewOptionLabel,
  inputPlaceholder,
  inputAriaLabel,
  cancelAriaLabel,
  value,
  options,
  deletableOptions,
  fieldError,
  canManage,
  isAdding,
  newOptionInput,
  addError,
  savingOption,
  deletingOptionId,
  inputBaseClasses,
  inputRef,
  onSelectValue,
  onOpenAddBox,
  onCloseAddBox,
  onInputChange,
  onSaveNewOption,
  onDeleteCustomOption
}) => (
  <div>
    <label
      htmlFor={id}
      className="block text-[11.5px] font-semibold uppercase tracking-wide text-[#334155] mb-1.5"
    >
      {label} <span className="text-red-600 font-bold">*</span>
    </label>
    <select
      id={id}
      autoComplete="off"
      value={value}
      onChange={(e) => {
        if (e.target.value === ADD_NEW_SENTINEL) {
          onOpenAddBox();
          return;
        }
        if (isAdding) onCloseAddBox();
        onSelectValue(e.target.value);
      }}
      className={`${inputBaseClasses} ${
        fieldError ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
      }`}
    >
      <option value="">{emptyOptionLabel}</option>
      {options.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
      {canManage && <option value={ADD_NEW_SENTINEL}>{addNewOptionLabel}</option>}
    </select>

    {isAdding && (
      <div className="mt-2 p-2.5 rounded-lg border border-blue-200 bg-white shadow-sm space-y-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="text"
            aria-label={inputAriaLabel}
            value={newOptionInput}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSaveNewOption();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCloseAddBox();
              }
            }}
            placeholder={inputPlaceholder}
            maxLength={60}
            disabled={savingOption}
            className="flex-1 min-w-0 h-8 rounded-md border border-slate-300 px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8]"
          />
          <button
            type="button"
            onClick={onSaveNewOption}
            disabled={savingOption}
            className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#0f4c81] hover:bg-[#1565a8] text-white text-xs font-semibold disabled:opacity-50"
          >
            {savingOption ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            Add
          </button>
          <button
            type="button"
            onClick={onCloseAddBox}
            disabled={savingOption}
            aria-label={cancelAriaLabel}
            title="Cancel and close"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {deletableOptions.length > 0 && (
          <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500">Added:</span>
            {deletableOptions.map((opt) => (
              <span
                key={opt.id}
                className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700"
              >
                <span>{opt.value}</span>
                <button
                  type="button"
                  onClick={() => onDeleteCustomOption(opt)}
                  disabled={deletingOptionId === opt.id || savingOption}
                  aria-label={`Delete ${opt.value}`}
                  title={`Delete ${opt.value}`}
                  className="p-0.5 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                >
                  {deletingOptionId === opt.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                </button>
              </span>
            ))}
          </div>
        )}
        {addError && <p className="text-[11px] text-red-700">{addError}</p>}
      </div>
    )}

    {fieldError && <p className="text-xs text-red-700 mt-1">{fieldError}</p>}
  </div>
);

export const SpecificationChangeFields: React.FC<SpecificationChangeFieldsProps> = ({
  values,
  onChange,
  fieldErrors = {},
  changeNo,
  showChangeNoCard = false,
  disabled = false,
  divisionOptions = LOCATION_DIVISIONS,
  lineOptions = LINE_OPTIONS,
  divisionOptionRecords = [],
  lineOptionRecords = [],
  currentUserId = null,
  isAdmin = false,
  canAddDropdownOptions = false,
  onAddDropdownOption,
  onDeleteDropdownOption
}) => {
  const inputBaseClasses =
    'w-full h-10 rounded-lg border px-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400';

  const [addingField, setAddingField] = useState<ManagedDropdownFieldKey | null>(null);
  const [newOptionInput, setNewOptionInput] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [savingOption, setSavingOption] = useState(false);
  const [deletingOptionId, setDeletingOptionId] = useState<string | null>(null);

  const divisionInputRef = useRef<HTMLInputElement | null>(null);
  const lineInputRef = useRef<HTMLInputElement | null>(null);

  const focusFieldInput = (fieldKey: ManagedDropdownFieldKey) => {
    requestAnimationFrame(() => {
      const target = fieldKey === 'DIVISION' ? divisionInputRef.current : lineInputRef.current;
      target?.focus();
    });
  };

  useEffect(() => {
    if (!addingField) return;
    focusFieldInput(addingField);
  }, [addingField]);

  const effectiveDivisionOptions = useMemo(
    () => mergeWithCurrentValue(divisionOptions, values.locationDivision),
    [divisionOptions, values.locationDivision]
  );
  const effectiveLineOptions = useMemo(
    () => mergeWithCurrentValue(lineOptions, values.line),
    [lineOptions, values.line]
  );

  const canManage = Boolean(canAddDropdownOptions && onAddDropdownOption && !disabled);

  const deletableDivisionOptions = useMemo(() => {
    if (!canManage || !onDeleteDropdownOption) return [];
    return divisionOptionRecords.filter(
      (opt) =>
        !isDefaultDropdownOption('DIVISION', opt.value) &&
        (isAdmin || (Boolean(currentUserId) && opt.createdById === currentUserId))
    );
  }, [canManage, onDeleteDropdownOption, divisionOptionRecords, isAdmin, currentUserId]);

  const deletableLineOptions = useMemo(() => {
    if (!canManage || !onDeleteDropdownOption) return [];
    return lineOptionRecords.filter(
      (opt) =>
        !isDefaultDropdownOption('LINE', opt.value) &&
        (isAdmin || (Boolean(currentUserId) && opt.createdById === currentUserId))
    );
  }, [canManage, onDeleteDropdownOption, lineOptionRecords, isAdmin, currentUserId]);

  const openAddBox = (fieldKey: ManagedDropdownFieldKey) => {
    if (!canManage) return;
    setAddingField(fieldKey);
    setNewOptionInput('');
    setAddError(null);
    focusFieldInput(fieldKey);
  };

  const closeAddBox = () => {
    setAddingField(null);
    setNewOptionInput('');
    setAddError(null);
  };

  const handleDeleteCustomOption = async (
    fieldKey: ManagedDropdownFieldKey,
    opt: DropdownOption
  ) => {
    if (!onDeleteDropdownOption || deletingOptionId || savingOption) return;
    setDeletingOptionId(opt.id);
    setAddError(null);
    try {
      await onDeleteDropdownOption(opt);
      setNewOptionInput('');
      setAddError(null);
      focusFieldInput(fieldKey);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to delete option.');
    } finally {
      setDeletingOptionId(null);
    }
  };

  const handleSaveNewOption = async (fieldKey: ManagedDropdownFieldKey) => {
    if (!onAddDropdownOption || savingOption) return;
    const cleaned = normalizeOptionLabel(newOptionInput);
    if (!cleaned) {
      setAddError('Enter a non-empty option name.');
      focusFieldInput(fieldKey);
      return;
    }
    if (cleaned.length > 60) {
      setAddError('Option name must be 60 characters or fewer.');
      focusFieldInput(fieldKey);
      return;
    }
    if (!/[A-Za-z0-9]/.test(cleaned)) {
      setAddError('Option name must include letters or numbers.');
      focusFieldInput(fieldKey);
      return;
    }
    const existingList =
      fieldKey === 'DIVISION' ? effectiveDivisionOptions : effectiveLineOptions;
    const cleanedKey = normalizeOptionKey(cleaned);
    const existingMatch = existingList.find((opt) => normalizeOptionKey(opt) === cleanedKey);
    if (existingMatch) {
      setAddError(`"${existingMatch}" already exists in the dropdown.`);
      focusFieldInput(fieldKey);
      return;
    }

    setSavingOption(true);
    setAddError(null);
    try {
      const savedValue = await onAddDropdownOption(fieldKey, cleaned);
      if (fieldKey === 'DIVISION') {
        onChange({ locationDivision: savedValue });
      } else {
        onChange({ line: savedValue });
      }
      closeAddBox();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to save new option.');
      focusFieldInput(fieldKey);
    } finally {
      setSavingOption(false);
    }
  };

  return (
    <fieldset disabled={disabled} className="p-4 sm:p-5 space-y-4 bg-white disabled:opacity-75">
      {/* 1. Type* and Note or Change Number */}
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
            value={values.requestType}
            onChange={(e) => onChange({ requestType: e.target.value })}
            className={`${inputBaseClasses} ${
              fieldErrors['requestType'] ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
            }`}
          >
            <option value="">-- Select Type --</option>
            {REQUEST_TYPES.map((t) => (
              <option key={t} value={t}>
                {formatRequestTypeLabel(t)}
              </option>
            ))}
          </select>
          {fieldErrors['requestType'] && (
            <p className="text-xs text-red-700 mt-1">{fieldErrors['requestType']}</p>
          )}
        </div>

        <div className={showChangeNoCard ? 'md:col-span-8' : 'md:col-span-8 md:pt-[22px]'}>
          {showChangeNoCard ? (
            <div>
              <span className="block text-xs font-bold uppercase tracking-wide text-[#0f2b5c] mb-1.5">
                Change Number
              </span>
              <div className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50/90 px-3 flex items-center">
                {changeNo ? (
                  <span className="font-mono text-sm font-bold text-navy-900">{changeNo}</span>
                ) : (
                  <span className="text-xs sm:text-sm font-medium text-slate-500">
                    Auto-generated after GPS TL/GL approval
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="min-h-[40px] rounded-lg border border-blue-200/80 bg-[#f4f9fd] px-3.5 py-2 text-xs text-[#0f2b5c] flex items-start sm:items-center gap-2.5 leading-snug shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="w-6 h-6 rounded-full bg-white text-[#0f4c81] border border-blue-200/90 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 shadow-sm">
                <Info className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <span>
                <strong className="font-bold text-[#0f2b5c]">Note:</strong> If Disuse, user has to
                raise the request for old part and stock should be zero from GPS.
              </span>
            </div>
          )}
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
          <ManagedDropdownSelect
            id="field-location"
            label="Division"
            emptyOptionLabel="-- Select Division --"
            addNewOptionLabel="+ Add New Division..."
            inputPlaceholder="Enter new division..."
            inputAriaLabel="New Division name"
            cancelAriaLabel="Cancel adding division"
            value={values.locationDivision}
            options={effectiveDivisionOptions}
            deletableOptions={deletableDivisionOptions}
            fieldError={fieldErrors['locationDivision']}
            canManage={canManage}
            isAdding={addingField === 'DIVISION'}
            newOptionInput={newOptionInput}
            addError={addError}
            savingOption={savingOption}
            deletingOptionId={deletingOptionId}
            inputBaseClasses={inputBaseClasses}
            inputRef={divisionInputRef}
            onSelectValue={(val) => onChange({ locationDivision: val })}
            onOpenAddBox={() => openAddBox('DIVISION')}
            onCloseAddBox={closeAddBox}
            onInputChange={(val) => {
              setNewOptionInput(val);
              if (addError) setAddError(null);
            }}
            onSaveNewOption={() => handleSaveNewOption('DIVISION')}
            onDeleteCustomOption={(opt) => handleDeleteCustomOption('DIVISION', opt)}
          />

          <ManagedDropdownSelect
            id="field-line"
            label="Line"
            emptyOptionLabel="-- Select Line --"
            addNewOptionLabel="+ Add New Line..."
            inputPlaceholder="Enter new line..."
            inputAriaLabel="New Line name"
            cancelAriaLabel="Cancel adding line"
            value={values.line}
            options={effectiveLineOptions}
            deletableOptions={deletableLineOptions}
            fieldError={fieldErrors['line']}
            canManage={canManage}
            isAdding={addingField === 'LINE'}
            newOptionInput={newOptionInput}
            addError={addError}
            savingOption={savingOption}
            deletingOptionId={deletingOptionId}
            inputBaseClasses={inputBaseClasses}
            inputRef={lineInputRef}
            onSelectValue={(val) => onChange({ line: val })}
            onOpenAddBox={() => openAddBox('LINE')}
            onCloseAddBox={closeAddBox}
            onInputChange={(val) => {
              setNewOptionInput(val);
              if (addError) setAddError(null);
            }}
            onSaveNewOption={() => handleSaveNewOption('LINE')}
            onDeleteCustomOption={(opt) => handleDeleteCustomOption('LINE', opt)}
          />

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
              value={values.operation}
              onChange={(e) => onChange({ operation: e.target.value })}
              placeholder="Enter operation"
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
            value={values.purpose}
            onChange={(e) => onChange({ purpose: e.target.value })}
            placeholder="Enter purpose of part specification change"
            className={`${inputBaseClasses} ${
              fieldErrors['purpose'] ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
            }`}
          />
          {fieldErrors['purpose'] && (
            <p className="text-xs text-red-700 mt-1">{fieldErrors['purpose']}</p>
          )}
          {values.purpose.trim() === 'Other' && (
            <div className="mt-2.5">
              <label
                htmlFor="field-purpose-other-detail"
                className="block text-[11px] font-semibold text-[#0f2b5c] mb-1"
              >
                Specify Other Purpose
              </label>
              <input
                id="field-purpose-other-detail"
                type="text"
                autoComplete="off"
                maxLength={300}
                value={values.purposeOtherDetail ?? ''}
                onChange={(e) => onChange({ purposeOtherDetail: e.target.value })}
                placeholder="Enter details for Other purpose"
                className={`${inputBaseClasses} ${
                  fieldErrors['purposeOtherDetail']
                    ? 'border-red-500 bg-red-50'
                    : 'border-slate-300 bg-white'
                }`}
              />
              {fieldErrors['purposeOtherDetail'] && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors['purposeOtherDetail']}</p>
              )}
            </div>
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
            value={values.changingPoint}
            onChange={(e) => onChange({ changingPoint: e.target.value })}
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
    </fieldset>
  );
};
