import React from 'react';
import { Info } from 'lucide-react';
import { LINE_OPTIONS, LOCATION_DIVISIONS, REQUEST_TYPES } from '../types';
import { RequestEditableFields } from '../utils/requestValidation';

interface SpecificationChangeFieldsProps {
  values: RequestEditableFields;
  onChange: (patch: Partial<RequestEditableFields>) => void;
  fieldErrors?: Record<string, string>;
  changeNo?: string | null;
  showChangeNoCard?: boolean;
  disabled?: boolean;
}

export const SpecificationChangeFields: React.FC<SpecificationChangeFieldsProps> = ({
  values,
  onChange,
  fieldErrors = {},
  changeNo,
  showChangeNoCard = false,
  disabled = false
}) => {
  const inputBaseClasses =
    'w-full h-10 rounded-lg border px-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400';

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
                {t}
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
                <strong className="font-bold text-[#0f2b5c]">Note:</strong> User has to raise the
                request for old part and stock should be zero from GPS.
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
              value={values.locationDivision}
              onChange={(e) => onChange({ locationDivision: e.target.value })}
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
              value={values.line}
              onChange={(e) => onChange({ line: e.target.value })}
              className={`${inputBaseClasses} ${
                fieldErrors['line'] ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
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
              value={values.operation}
              onChange={(e) => onChange({ operation: e.target.value })}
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
