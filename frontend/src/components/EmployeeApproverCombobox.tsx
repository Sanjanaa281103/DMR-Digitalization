import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import { formatDesignationDisplay } from '../utils/designationDisplay';
import { DirectoryEmployeeOption } from '../types';

interface EmployeeApproverComboboxProps {
  id?: string;
  ariaLabel: string;
  value: string;
  employees: DirectoryEmployeeOption[];
  loadingEmployees?: boolean;
  hasError?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  placeholder?: string;
  pinEmployeeCode?: string;
  onSelect: (employeeCode: string) => void;
  onSelectEmployee?: (employee: DirectoryEmployeeOption | null) => void;
}

const MAX_RENDERED_OPTIONS = 200;

function stripLeadingZeros(val: string): string {
  return val.replace(/^0+/, '') || '0';
}

function normalizeCodeForMatch(val: string | null | undefined): string {
  const upper = (val ?? '').trim().toUpperCase();
  if (!upper) return '';
  if (/^\d+$/.test(upper)) return stripLeadingZeros(upper);
  const eMatch = /^E(\d+)$/.exec(upper);
  if (eMatch) return stripLeadingZeros(eMatch[1]);
  return upper;
}

export const EmployeeApproverCombobox: React.FC<EmployeeApproverComboboxProps> = ({
  id,
  ariaLabel,
  value,
  employees,
  loadingEmployees = false,
  hasError = false,
  disabled = false,
  allowClear = true,
  placeholder = 'Enter name',
  pinEmployeeCode,
  onSelect,
  onSelectEmployee
}) => {
  const selectedEmployee = useMemo(() => {
    const rawValue = value.trim().toUpperCase();
    if (!rawValue) return undefined;
    const exact = employees.find((e) => e.employeeCode.trim().toUpperCase() === rawValue);
    if (exact) return exact;
    const normValue = normalizeCodeForMatch(rawValue);
    return employees.find((e) => normalizeCodeForMatch(e.employeeCode) === normValue);
  }, [employees, value]);

  const formatDisplay = useCallback(
    (emp?: DirectoryEmployeeOption, fallbackCode?: string) =>
      emp ? emp.displayName : fallbackCode || '',
    []
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(() => formatDisplay(selectedEmployee, value));
  const [activeIndex, setActiveIndex] = useState(0);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery(formatDisplay(selectedEmployee, value));
    }
  }, [value, selectedEmployee, open]);

  const trimmed = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!open) return [] as DirectoryEmployeeOption[];
    if (!trimmed) return employees;

    const qDigitSource = /^\d+$/.test(trimmed)
      ? trimmed
      : /^e(\d+)$/i.test(trimmed)
      ? trimmed.slice(1)
      : null;
    const normalizedDigitQuery = qDigitSource ? stripLeadingZeros(qDigitSource) : null;

    return employees.filter((emp) => {
      const codeLower = emp.employeeCode.toLowerCase();
      if (
        codeLower.includes(trimmed) ||
        emp.displayName.toLowerCase().includes(trimmed) ||
        emp.designation.toLowerCase().includes(trimmed) ||
        (emp.designationDisplay ?? '').toLowerCase().includes(trimmed) ||
        emp.departmentName.toLowerCase().includes(trimmed) ||
        emp.departmentCode.toLowerCase().includes(trimmed) ||
        (emp.email ?? '').toLowerCase().includes(trimmed) ||
        formatDisplay(emp).toLowerCase() === trimmed
      ) {
        return true;
      }
      if (normalizedDigitQuery) {
        const rawCode = emp.employeeCode.trim();
        const empDigits = /^\d+$/.test(rawCode)
          ? rawCode
          : /^e(\d+)$/i.test(rawCode)
          ? rawCode.slice(1)
          : null;
        if (empDigits) {
          return stripLeadingZeros(empDigits).includes(normalizedDigitQuery);
        }
      }
      return false;
    });
  }, [open, trimmed, employees, formatDisplay]);

  const visibleEmployees = useMemo(() => {
    const pinnedNorm = normalizeCodeForMatch(pinEmployeeCode);
    if (!pinnedNorm) {
      return filtered.slice(0, MAX_RENDERED_OPTIONS);
    }
    const pinnedIdx = filtered.findIndex(
      (emp) => normalizeCodeForMatch(emp.employeeCode) === pinnedNorm
    );
    if (pinnedIdx <= 0) {
      return filtered.slice(0, MAX_RENDERED_OPTIONS);
    }
    const pinned = filtered[pinnedIdx];
    return [pinned, ...filtered.slice(0, pinnedIdx), ...filtered.slice(pinnedIdx + 1)].slice(
      0,
      MAX_RENDERED_OPTIONS
    );
  }, [filtered, pinEmployeeCode]);

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const desiredWidth = Math.min(Math.max(rect.width, 320), Math.max(260, window.innerWidth - 24));
    const maxLeft = Math.max(12, window.innerWidth - desiredWidth - 12);
    const left = Math.min(Math.max(12, rect.left), maxLeft);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    setDropdownStyle({
      position: 'fixed',
      left,
      width: desiredWidth,
      zIndex: 60,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 })
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setDropdownStyle(null);
      return;
    }
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!listboxRef.current || !listboxRef.current.contains(target))
      ) {
        setOpen(false);
        setQuery(formatDisplay(selectedEmployee, value));
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [selectedEmployee, value]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed, open]);

  const handleSelectOption = (emp: DirectoryEmployeeOption) => {
    onSelect(emp.employeeCode);
    onSelectEmployee?.(emp);
    setQuery(formatDisplay(emp));
    setOpen(false);
  };

  const handleClear = () => {
    onSelect('');
    onSelectEmployee?.(null);
    setQuery('');
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery(formatDisplay(selectedEmployee, value));
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else if (visibleEmployees.length > 0) {
        setActiveIndex((prev) => Math.min(prev + 1, visibleEmployees.length - 1));
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (open && visibleEmployees.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(prev - 1, 0));
      }
      return;
    }
    if (e.key === 'Enter' && open && visibleEmployees.length > 0) {
      const picked = visibleEmployees[activeIndex];
      if (picked) {
        e.preventDefault();
        handleSelectOption(picked);
      }
    }
  };

  const listboxId = id ? `${id}-listbox` : `emp-listbox-${ariaLabel.replace(/\s+/g, '-')}`;

  const dropdownList = open && !disabled ? (
    <ul
      ref={listboxRef}
      id={listboxId}
      role="listbox"
      style={dropdownStyle ?? undefined}
      className={`${
        dropdownStyle ? '' : 'mt-1 w-full'
      } max-h-60 overflow-y-auto rounded-xl border border-blue-200 bg-white shadow-[0_12px_32px_-8px_rgba(15,39,68,0.22)] text-xs divide-y divide-slate-100`}
    >
      {loadingEmployees ? (
        <li className="px-3.5 py-2.5 text-slate-500">Loading employees...</li>
      ) : visibleEmployees.length === 0 ? (
        <li className="px-3.5 py-2.5 text-slate-500">No matching employees found</li>
      ) : (
        <>
          {visibleEmployees.map((emp, idx) => {
            const isHighlighted = idx === activeIndex;
            const isSelected = Boolean(
              value.trim() &&
                normalizeCodeForMatch(emp.employeeCode) === normalizeCodeForMatch(value)
            );
            return (
              <li key={emp.employeeCode} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectOption(emp);
                  }}
                  className={`w-full text-left px-3.5 py-2 transition-colors ${
                    isSelected
                      ? 'bg-blue-50 font-semibold text-navy-900'
                      : isHighlighted
                      ? 'bg-slate-100'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-navy-900 truncate">{emp.displayName}</span>
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                      {emp.employeeCode}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 truncate mt-0.5">
                    {emp.designationDisplay ?? formatDesignationDisplay(emp.designation)} &bull;{' '}
                    {emp.departmentName || emp.departmentCode}
                  </div>
                </button>
              </li>
            );
          })}
          {filtered.length > MAX_RENDERED_OPTIONS && (
            <li className="px-3.5 py-1.5 text-[11px] text-slate-500 bg-slate-50">
              Showing first {MAX_RENDERED_OPTIONS} of {filtered.length} matching employees — type
              to narrow results
            </li>
          )}
        </>
      )}
    </ul>
  ) : null;

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          disabled={disabled}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel}
          title={selectedEmployee ? `${selectedEmployee.displayName} (${selectedEmployee.employeeCode})` : undefined}
          value={query}
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            if (selectedEmployee) {
              setQuery('');
            }
          }}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            setActiveIndex(0);
            setOpen(true);
            if (!next.trim()) {
              onSelect('');
              onSelectEmployee?.(null);
            }
          }}
          placeholder={placeholder}
          className={`w-full h-9 rounded-lg border pl-7 ${
            value && allowClear && !disabled ? 'pr-10' : 'pr-6'
          } text-xs text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400 disabled:bg-slate-100 disabled:cursor-not-allowed ${
            hasError ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
          }`}
        />
        {value && allowClear && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            onClick={handleClear}
            aria-label={`Clear ${ariaLabel}`}
            className="absolute right-5 text-slate-400 hover:text-slate-700 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setOpen((prev) => {
              const next = !prev;
              if (next && selectedEmployee) {
                setQuery('');
              }
              return next;
            });
          }}
          aria-label={`Toggle ${ariaLabel} list`}
          className="absolute right-1 text-slate-400 hover:text-navy-800 disabled:opacity-50"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {dropdownList &&
        (typeof document !== 'undefined' && dropdownStyle
          ? createPortal(dropdownList, document.body)
          : dropdownList)}
    </div>
  );
};
