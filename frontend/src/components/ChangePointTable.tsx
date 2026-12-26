import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, Search, ChevronDown, Table2, RotateCcw, Check } from 'lucide-react';
import { partCatalogService } from '../services/partCatalogService';
import { ChangePointRow, PartCatalogItem } from '../types';

interface ChangePointTableProps {
  rows: ChangePointRow[];
  onChange: (nextRows: ChangePointRow[]) => void;
  fieldErrors?: Record<string, string>;
  readOnly?: boolean;
  embedded?: boolean;
}

interface PartComboboxProps {
  rowIndex: number;
  value: string;
  catalog: PartCatalogItem[];
  loadingCatalog?: boolean;
  hasError?: boolean;
  onSelect: (partNumber: string) => void;
}

const MAX_RENDERED_PART_OPTIONS = 100;
const DROPDOWN_MAX_HEIGHT_PX = 300;
const DROPDOWN_GAP_PX = 4;
const VIEWPORT_PADDING_PX = 12;

const PartCombobox: React.FC<PartComboboxProps> = ({
  rowIndex,
  value,
  catalog,
  loadingCatalog = false,
  hasError,
  onSelect
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputBoxRef = useRef<HTMLDivElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  const trimmed = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!open) return [] as PartCatalogItem[];
    if (!trimmed) return catalog;
    return catalog.filter(
      (p) =>
        p.gpsPartNumber.toLowerCase().includes(trimmed) ||
        p.descriptionSpec.toLowerCase().includes(trimmed) ||
        (p.specification?.toLowerCase().includes(trimmed) ?? false) ||
        p.category.toLowerCase().includes(trimmed) ||
        (p.location?.toLowerCase().includes(trimmed) ?? false)
    );
  }, [open, trimmed, catalog]);
  const visibleParts = useMemo(() => filtered.slice(0, MAX_RENDERED_PART_OPTIONS), [filtered]);

  const updatePosition = useCallback(() => {
    const anchor = inputBoxRef.current ?? containerRef.current;
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    // Hide cleanly if scrolled off-screen vertically or horizontally inside a scroll container
    if (
      rect.width <= 0 ||
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right <= 0 ||
      rect.left >= window.innerWidth
    ) {
      setOpen(false);
      return;
    }

    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - VIEWPORT_PADDING_PX - DROPDOWN_GAP_PX);
    const spaceAbove = Math.max(0, rect.top - VIEWPORT_PADDING_PX - DROPDOWN_GAP_PX);
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const availableSpace = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.min(DROPDOWN_MAX_HEIGHT_PX, Math.max(120, Math.floor(availableSpace)));

    // Align directly with the GPS Part Number input box width & left edge
    const clampedWidth = Math.min(rect.width, Math.max(140, window.innerWidth - VIEWPORT_PADDING_PX * 2));
    const maxLeft = Math.max(VIEWPORT_PADDING_PX, window.innerWidth - clampedWidth - VIEWPORT_PADDING_PX);
    const left = Math.min(Math.max(VIEWPORT_PADDING_PX, rect.left), maxLeft);

    setDropdownStyle({
      position: 'fixed',
      left,
      width: clampedWidth,
      maxHeight,
      zIndex: 45,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + DROPDOWN_GAP_PX }
        : { top: rect.bottom + DROPDOWN_GAP_PX })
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
        setQuery(value);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const selectedIdx = value ? visibleParts.findIndex((p) => p.gpsPartNumber === value) : -1;
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [trimmed, open]);

  useEffect(() => {
    if (!open) return;
    const activeEl = optionRefs.current[activeIndex];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  const handleSelectOption = (partNumber: string) => {
    setQuery(partNumber);
    onSelect(partNumber);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery(value);
      }
      return;
    }
    if (e.key === 'Tab') {
      if (open) {
        setOpen(false);
        setQuery(value);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (visibleParts.length > 0) {
        setActiveIndex((prev) => Math.min(prev + 1, visibleParts.length - 1));
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (open && visibleParts.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(prev - 1, 0));
      }
      return;
    }
    if (e.key === 'Enter' && open && visibleParts.length > 0) {
      const selected = visibleParts[activeIndex];
      if (selected) {
        e.preventDefault();
        handleSelectOption(selected.gpsPartNumber);
      }
    }
  };

  const listboxId = `part-listbox-${rowIndex}`;

  const dropdownList = open ? (
    <ul
      ref={listboxRef}
      id={listboxId}
      role="listbox"
      aria-label={`Row ${rowIndex + 1} GPS Part Number options`}
      style={dropdownStyle ?? undefined}
      className={`${
        dropdownStyle ? '' : 'absolute left-0 right-0 mt-1 max-h-[300px] z-40'
      } overflow-y-auto overscroll-contain rounded-lg border border-blue-200 bg-white shadow-[0_12px_28px_-6px_rgba(15,39,68,0.2)] text-xs divide-y divide-slate-100`}
    >
      {loadingCatalog ? (
        <li className="px-3 py-3 text-slate-500">Loading Part Master catalog...</li>
      ) : visibleParts.length === 0 ? (
        <li className="px-3 py-3 text-slate-500">No matching parts in Part Master</li>
      ) : (
        <>
          {visibleParts.map((part, idx) => {
            const isHighlighted = idx === activeIndex;
            const isSelected = part.gpsPartNumber === value;
            const tag = part.location || part.category;
            return (
              <li key={part.gpsPartNumber} role="option" aria-selected={isSelected}>
                <button
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectOption(part.gpsPartNumber);
                  }}
                  className={`w-full text-left px-2.5 py-2.5 transition-colors border-l-[3px] ${
                    isSelected
                      ? 'bg-[#eef5fe] border-l-[#1565a8] text-navy-900'
                      : isHighlighted
                      ? 'bg-slate-100 border-l-transparent'
                      : 'border-l-transparent hover:bg-[#f4f8fe]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
                    <span className="font-mono text-[11.5px] font-bold text-navy-900 break-all leading-tight">
                      {part.gpsPartNumber}
                    </span>
                    <div className="flex items-center gap-1 ml-auto shrink-0">
                      {tag && (
                        <span className="text-[9.5px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 max-w-[68px] truncate">
                          {tag}
                        </span>
                      )}
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#1565a8] shrink-0" aria-hidden="true" />
                      )}
                    </div>
                  </div>
                  <div className="text-[11.5px] text-slate-600 leading-snug whitespace-normal break-words mt-1">
                    {part.descriptionSpec || '—'}
                  </div>
                </button>
              </li>
            );
          })}
          {filtered.length > MAX_RENDERED_PART_OPTIONS && (
            <li className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50">
              Showing first {MAX_RENDERED_PART_OPTIONS} of {filtered.length} matching parts —
              type to narrow results
            </li>
          )}
        </>
      )}
    </ul>
  ) : null;

  return (
    <div ref={containerRef} className="relative">
      <div ref={inputBoxRef} className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          autoComplete="off"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? listboxId : undefined}
          aria-label={`Row ${rowIndex + 1} GPS Part Number`}
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            setOpen(true);
            if (!next.trim()) {
              onSelect('');
            }
          }}
          placeholder="Enter part number"
          className={`w-full h-9 rounded-lg border pl-[26px] pr-6 text-[13px] placeholder:text-xs text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400 ${
            hasError ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
          }`}
        />
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen((prev) => !prev)}
          aria-label={`Toggle part list for row ${rowIndex + 1}`}
          className="absolute right-1.5 text-slate-400 hover:text-navy-800"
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

export const ChangePointTable: React.FC<ChangePointTableProps> = ({
  rows,
  onChange,
  fieldErrors = {},
  readOnly = false,
  embedded = false
}) => {
  const [catalog, setCatalog] = useState<PartCatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const loadCatalog = useCallback(
    (forceRefresh = false) => {
      if (readOnly) return () => {};
      let active = true;
      setCatalogLoading(true);
      setCatalogError(null);
      partCatalogService
        .searchParts(undefined, { forceRefresh })
        .then((res) => {
          if (!active) return;
          setCatalog(res.parts);
        })
        .catch((err) => {
          if (!active) return;
          setCatalogError(
            err instanceof Error ? err.message : 'Unable to load GPS Part Master catalog.'
          );
        })
        .finally(() => {
          if (active) setCatalogLoading(false);
        });
      return () => {
        active = false;
      };
    },
    [readOnly]
  );

  useEffect(() => loadCatalog(false), [loadCatalog]);

  const handleAddRow = () => {
    const nextSlNo = rows.length + 1;
    onChange([
      ...rows,
      {
        slNo: nextSlNo,
        gpsPartNumber: '',
        itemDescriptionSpec: '',
        presentValue: '',
        proposedValue: '',
        remarks: ''
      }
    ]);
  };

  const handleRemoveRow = (index: number) => {
    const filtered = rows
      .filter((_, idx) => idx !== index)
      .map((row, idx) => ({ ...row, slNo: idx + 1 }));
    onChange(filtered);
  };

  const handlePartSelect = (index: number, gpsPartNumber: string) => {
    const matched = catalog.find((p) => p.gpsPartNumber === gpsPartNumber);
    const updated = rows.map((row, idx) =>
      idx === index
        ? {
            ...row,
            gpsPartNumber,
            itemDescriptionSpec: matched ? matched.descriptionSpec : ''
          }
        : row
    );
    onChange(updated);
  };

  const handleFieldChange = (
    index: number,
    key: keyof Pick<
      ChangePointRow,
      'itemDescriptionSpec' | 'presentValue' | 'proposedValue' | 'remarks'
    >,
    value: string
  ) => {
    const updated = rows.map((row, idx) => (idx === index ? { ...row, [key]: value } : row));
    onChange(updated);
  };

  if (readOnly) {
    return (
      <div className={embedded ? '' : 'bg-white border border-slate-200/95 rounded-xl overflow-hidden'}>
        <div
          className={
            embedded
              ? 'px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white border-b border-blue-900/15 flex flex-wrap items-center justify-between gap-2'
              : 'px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2'
          }
        >
          <div className="flex items-center gap-2.5">
            <div
              className={
                embedded
                  ? 'w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0'
                  : 'w-8 h-8 rounded-lg bg-[#0f4c81] text-white flex items-center justify-center shadow-sm shrink-0'
              }
            >
              <Table2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3
              className={
                embedded
                  ? 'text-sm sm:text-[15px] font-bold tracking-tight text-white'
                  : 'text-[15px] font-bold text-navy-900'
              }
            >
              2. Change Point Information
            </h3>
          </div>
          <span
            className={
              embedded
                ? 'inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-semibold text-white tabular-nums'
                : 'inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#e8eff8] text-xs font-bold text-navy-900 border border-navy-200/70 tabular-nums'
            }
          >
            {rows.length} {rows.length === 1 ? 'Row' : 'Rows'}
          </span>
        </div>

        <div className="overflow-x-auto bg-white">
          <table className="w-full min-w-[920px] table-fixed divide-y divide-slate-200/80 text-sm">
            <colgroup>
              <col className="w-[7%]" />
              <col className="w-[19%]" />
              <col className="w-[32%]" />
              <col className="w-[13%]" />
              <col className="w-[13%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-[11.5px] font-semibold uppercase tracking-[0.03em] border-b border-[#D2E4EE]">
              <tr>
                <th className="px-2 py-3 text-center font-bold whitespace-nowrap">Sl. No.</th>
                <th className="px-3 py-3 text-left font-bold whitespace-nowrap">GPS Part Number</th>
                <th className="px-3 py-3 text-left font-bold whitespace-nowrap">
                  Item Description &amp; Specification
                </th>
                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">Present</th>
                <th className="px-3 py-3 text-center font-bold whitespace-nowrap">Proposed</th>
                <th className="px-3 py-3 text-left font-bold whitespace-nowrap">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/75 bg-white">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                    No Change Point Information rows recorded.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr
                    key={row.id ?? `${row.slNo}-${idx}`}
                    className="bg-white hover:bg-[#f5f9fd] transition-colors"
                  >
                    <td className="px-2 py-3 align-middle text-center whitespace-nowrap">
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-blue-50 text-[#0f4c81] border border-blue-200/80 text-xs font-bold tabular-nums">
                        {row.slNo ?? idx + 1}
                      </span>
                    </td>
                    <td className="px-3 py-3 align-middle font-mono text-xs sm:text-[13px] font-semibold text-navy-900 break-words">
                      {row.gpsPartNumber || '—'}
                    </td>
                    <td className="px-3 py-3 align-middle text-[13px] text-slate-800 leading-snug break-words">
                      {row.itemDescriptionSpec || '—'}
                    </td>
                    <td className="px-3 py-3 align-middle text-center text-[13px] text-slate-700 break-words tabular-nums">
                      {row.presentValue || '—'}
                    </td>
                    <td className="px-3 py-3 align-middle text-center text-[13px] font-semibold text-navy-900 break-words tabular-nums">
                      {row.proposedValue || '—'}
                    </td>
                    <td className="px-3 py-3 align-middle text-[13px] text-slate-600 break-words">
                      {row.remarks || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? '' : 'space-y-3.5'}>
      <div
        className={`flex flex-wrap items-center justify-between gap-3 ${
          embedded
            ? 'px-5 py-2.5 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white border-b border-blue-900/15'
            : ''
        }`}
      >
        <div className={embedded ? 'flex items-center gap-2.5' : ''}>
          {embedded && (
            <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
              <Table2 className="w-4 h-4" aria-hidden="true" />
            </div>
          )}
          <h3
            className={`font-bold tracking-tight ${
              embedded ? 'text-sm sm:text-[15px] text-white' : 'text-sm text-[#0f2b5c]'
            }`}
          >
            2. Change Point Information
          </h3>
        </div>

        <button
          type="button"
          onClick={handleAddRow}
          className={`h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold rounded-lg shadow-sm transition-colors focus:outline-none focus:ring-2 ${
            embedded
              ? 'text-[#0f4c81] bg-white hover:bg-blue-50 border border-white/40 focus:ring-white/60'
              : 'text-white bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] border border-white/30 focus:ring-white/40'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          Add Row
        </button>
      </div>

      {catalogError && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-2 p-3 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg ${
            embedded ? 'mx-5 mt-3.5 mb-1' : ''
          }`}
        >
          <span>{catalogError}</span>
          <button
            type="button"
            onClick={() => loadCatalog(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100/60 transition-colors shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {fieldErrors['items'] && (
        <div
          role="alert"
          className={`p-3 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg ${
            embedded ? 'mx-5 mt-3.5 mb-1' : ''
          }`}
        >
          {fieldErrors['items']}
        </div>
      )}

      <div
        className={`overflow-x-auto bg-white ${
          embedded ? '' : 'border border-slate-200/95 rounded-xl'
        }`}
      >
        <table className="w-full min-w-[1080px] table-fixed divide-y divide-slate-200/80 text-sm">
          <colgroup>
            <col className="w-[6%]" />
            <col className="w-[15%]" />
            <col className="w-[32%]" />
            <col className="w-[13%]" />
            <col className="w-[13%]" />
            <col className="w-[15%]" />
            <col className="w-[6%]" />
          </colgroup>
          <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-[11.5px] font-semibold uppercase tracking-[0.03em] border-b border-[#D2E4EE]">
            <tr>
              <th className="px-2 py-3 align-middle text-center font-bold whitespace-nowrap">
                Sl. No.
              </th>
              <th className="pl-[19px] pr-2.5 py-3 align-middle text-left font-bold whitespace-nowrap">
                GPS Part Number{' '}
                <span className="text-red-600 font-bold">*</span>
              </th>
              <th className="pl-[21px] pr-2.5 py-3 align-middle text-left font-bold whitespace-nowrap">
                Item Description &amp; Specification
              </th>
              <th className="pl-[21px] pr-2.5 py-3 align-middle text-left font-bold whitespace-nowrap">
                Present{' '}
                <span className="text-red-600 font-bold">*</span>
              </th>
              <th className="pl-[21px] pr-2.5 py-3 align-middle text-left font-bold whitespace-nowrap">
                Proposed{' '}
                <span className="text-red-600 font-bold">*</span>
              </th>
              <th className="pl-[21px] pr-2.5 py-3 align-middle text-left font-bold whitespace-nowrap">
                Remarks
              </th>
              <th className="px-2 py-3 align-middle text-center font-bold whitespace-nowrap">
                Action
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200/75 bg-white">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-sm text-slate-500"
                >
                  No Change Point Information rows added yet. Click <strong>Add Row</strong> to add parts.
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => {
                const partErr = fieldErrors[`items.${idx}.gpsPartNumber`];
                const descErr = fieldErrors[`items.${idx}.itemDescriptionSpec`];
                const presErr = fieldErrors[`items.${idx}.presentValue`];
                const propErr = fieldErrors[`items.${idx}.proposedValue`];
                const cellPx = 'px-2.5 py-2.5';
                const rowInputFocus =
                  'shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400';
                const rowInputBorder = 'border-slate-300 bg-white';

                return (
                  <tr
                    key={`${row.slNo}-${idx}`}
                    className={`align-top transition-colors duration-150 ${
                      embedded
                        ? 'bg-white hover:bg-[#f5f9fd]'
                        : 'bg-white hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="px-2 py-2.5 text-center whitespace-nowrap">
                      <div className="h-9 flex items-center justify-center">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-blue-50 text-[#0f4c81] border border-blue-200/80 text-xs font-bold tabular-nums">
                          {idx + 1}
                        </span>
                      </div>
                    </td>

                    <td className={cellPx}>
                      <div>
                        <PartCombobox
                          rowIndex={idx}
                          value={row.gpsPartNumber}
                          catalog={catalog}
                          loadingCatalog={catalogLoading}
                          hasError={Boolean(partErr)}
                          onSelect={(partNum) => handlePartSelect(idx, partNum)}
                        />
                        {partErr && <p className="text-xs text-red-700 mt-1">{partErr}</p>}
                      </div>
                    </td>

                    <td className={cellPx}>
                      <div>
                        <input
                          type="text"
                          autoComplete="off"
                          maxLength={300}
                          aria-label={`Row ${idx + 1} Item Description & Specification`}
                          value={row.itemDescriptionSpec}
                          onChange={(e) =>
                            handleFieldChange(idx, 'itemDescriptionSpec', e.target.value)
                          }
                          placeholder="Item description and specification"
                          className={`w-full h-9 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${
                            descErr ? 'border-red-500 bg-red-50' : rowInputBorder
                          }`}
                        />
                        {descErr && <p className="text-xs text-red-700 mt-1">{descErr}</p>}
                      </div>
                    </td>

                    <td className={cellPx}>
                      <div>
                        <input
                          type="text"
                          autoComplete="off"
                          aria-label={`Row ${idx + 1} Present`}
                          value={row.presentValue}
                          onChange={(e) =>
                            handleFieldChange(idx, 'presentValue', e.target.value)
                          }
                          placeholder="e.g. 10 Nos"
                          className={`w-full h-9 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${
                            presErr ? 'border-red-500 bg-red-50' : rowInputBorder
                          }`}
                        />
                        {presErr && <p className="text-xs text-red-700 mt-1">{presErr}</p>}
                      </div>
                    </td>

                    <td className={cellPx}>
                      <div>
                        <input
                          type="text"
                          autoComplete="off"
                          aria-label={`Row ${idx + 1} Proposed`}
                          value={row.proposedValue}
                          onChange={(e) =>
                            handleFieldChange(idx, 'proposedValue', e.target.value)
                          }
                          placeholder="e.g. 40 Nos"
                          className={`w-full h-9 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${
                            propErr ? 'border-red-500 bg-red-50' : rowInputBorder
                          }`}
                        />
                        {propErr && <p className="text-xs text-red-700 mt-1">{propErr}</p>}
                      </div>
                    </td>

                    <td className={cellPx}>
                      <input
                        type="text"
                        autoComplete="off"
                        aria-label={`Row ${idx + 1} Remarks`}
                        value={row.remarks}
                        onChange={(e) => handleFieldChange(idx, 'remarks', e.target.value)}
                        placeholder="Remarks"
                        className={`w-full h-9 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${rowInputBorder}`}
                      />
                    </td>

                    <td className="px-2 py-2.5 text-center">
                      <div className="h-9 flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="inline-flex items-center justify-center w-8 h-8 text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg border border-transparent hover:border-red-200 transition-colors"
                          aria-label={`Remove row ${idx + 1}`}
                          title="Remove row"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
