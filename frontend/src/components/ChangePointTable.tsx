import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Search, ChevronDown, Table2 } from 'lucide-react';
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
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(value);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [value]);

  const trimmed = query.trim().toLowerCase();
  const filtered = trimmed
    ? catalog.filter(
        (p) =>
          p.gpsPartNumber.toLowerCase().includes(trimmed) ||
          p.descriptionSpec.toLowerCase().includes(trimmed) ||
          (p.specification?.toLowerCase().includes(trimmed) ?? false) ||
          p.category.toLowerCase().includes(trimmed) ||
          (p.location?.toLowerCase().includes(trimmed) ?? false)
      )
    : catalog;
  const visibleParts = filtered.slice(0, MAX_RENDERED_PART_OPTIONS);

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          autoComplete="off"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label={`Row ${rowIndex + 1} GPS Part Number`}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            setOpen(true);
            if (!next.trim()) {
              onSelect('');
            }
          }}
          placeholder="Search part number or description..."
          className={`w-full h-10 rounded-lg border pl-8 pr-7 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1565a8]/20 focus:border-[#1565a8] hover:border-slate-400 ${
            hasError ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'
          }`}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setOpen((prev) => !prev)}
          aria-label={`Toggle part list for row ${rowIndex + 1}`}
          className="absolute right-2 text-slate-400 hover:text-navy-800"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {open && (
        <ul
          role="listbox"
          className="mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-lg text-xs divide-y divide-slate-100"
        >
          {loadingCatalog ? (
            <li className="px-3 py-2 text-slate-500">Loading Part Master catalog...</li>
          ) : visibleParts.length === 0 ? (
            <li className="px-3 py-2 text-slate-500">No matching parts in Part Master</li>
          ) : (
            <>
              {visibleParts.map((part) => (
                <li key={part.gpsPartNumber}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQuery(part.gpsPartNumber);
                      onSelect(part.gpsPartNumber);
                      setOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 hover:bg-navy-50 transition-colors ${
                      part.gpsPartNumber === value
                        ? 'bg-blue-50 font-semibold text-navy-900'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-navy-900">
                        {part.gpsPartNumber}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {part.location || part.category}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate mt-0.5">
                      {part.descriptionSpec}
                    </div>
                  </button>
                </li>
              ))}
              {filtered.length > MAX_RENDERED_PART_OPTIONS && (
                <li className="px-3 py-1.5 text-[11px] text-slate-500 bg-slate-50">
                  Showing first {MAX_RENDERED_PART_OPTIONS} of {filtered.length} matching parts —
                  type to narrow results
                </li>
              )}
            </>
          )}
        </ul>
      )}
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

  useEffect(() => {
    if (readOnly) return;
    let active = true;
    setCatalogLoading(true);
    setCatalogError(null);
    partCatalogService
      .searchParts()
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
  }, [readOnly]);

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
      <div>
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0f4c81] text-white flex items-center justify-center shadow-sm shrink-0">
              <Table2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="text-[15px] font-bold text-navy-900">Change Point Information</h3>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#e8eff8] text-xs font-bold text-navy-900 border border-navy-200/70 tabular-nums">
              {rows.length}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] table-fixed divide-y divide-slate-200 text-sm">
            <colgroup>
              <col className="w-[8%]" />
              <col className="w-[18%]" />
              <col className="w-[32%]" />
              <col className="w-[13%]" />
              <col className="w-[13%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-xs uppercase tracking-wider border-b border-[#D2E4EE]">
              <tr>
                <th className="pl-5 pr-3 py-3.5 align-middle text-center font-bold whitespace-nowrap">
                  SL. No.
                </th>
                <th className="px-3.5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                  GPS Part Number
                </th>
                <th className="px-3.5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                  Item Description &amp; Specification
                </th>
                <th className="px-3.5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                  Present
                </th>
                <th className="px-3.5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                  Proposed
                </th>
                <th className="pl-3.5 pr-5 py-3.5 align-middle text-left font-bold whitespace-nowrap">
                  Remarks
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 bg-white">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">
                    No Change Point Information rows recorded.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr
                    key={row.id ?? `${row.slNo}-${idx}`}
                    className="bg-white hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="pl-5 pr-3 py-3.5 align-middle text-center whitespace-nowrap">
                      <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-2 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-bold text-navy-900 tabular-nums">
                        {row.slNo ?? idx + 1}
                      </span>
                    </td>
                    <td className="px-3.5 py-3.5 align-middle font-mono text-[13px] font-bold text-navy-900 break-words">
                      {row.gpsPartNumber || '—'}
                    </td>
                    <td className="px-3.5 py-3.5 align-middle text-[13px] text-slate-800 leading-snug break-words">
                      {row.itemDescriptionSpec || '—'}
                    </td>
                    <td className="px-3.5 py-3.5 align-middle text-[13px] text-slate-700 break-words">
                      {row.presentValue || '—'}
                    </td>
                    <td className="px-3.5 py-3.5 align-middle text-[13px] font-semibold text-navy-900 break-words">
                      {row.proposedValue || '—'}
                    </td>
                    <td className="pl-3.5 pr-5 py-3.5 align-middle text-[13px] text-slate-600 break-words">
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
            ? 'px-5 py-3 bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488] text-white border-b border-blue-900/15'
            : ''
        }`}
      >
        <div className={embedded ? 'flex items-center gap-2.5' : ''}>
          {embedded && (
            <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
              <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          )}
          <h3
            className={`text-sm font-bold tracking-tight ${
              embedded ? 'text-white' : 'text-[#0f2b5c]'
            }`}
          >
            {readOnly ? 'Change Point Information' : '2. Change Point Information'}
          </h3>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleAddRow}
            className={`h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold rounded-lg shadow-sm transition-colors focus:outline-none focus:ring-2 ${
              embedded
                ? 'text-[#0f4c81] bg-white hover:bg-blue-50 border border-white/40 focus:ring-white/60'
                : 'text-white bg-[#185fa8] hover:bg-[#0b254d] border border-white/30 focus:ring-white/40'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Row
          </button>
        )}
      </div>

      {catalogError && (
        <div
          role="alert"
          className={`p-3 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg ${
            embedded ? 'mx-5 mt-3.5 mb-1' : ''
          }`}
        >
          {catalogError}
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
        <table className="w-full min-w-[1000px] table-fixed divide-y divide-slate-200/80 text-sm">
          <colgroup>
            {readOnly ? (
              <>
                <col className="w-[6%]" />
                <col className="w-[21%]" />
                <col className="w-[29%]" />
                <col className="w-[14%]" />
                <col className="w-[14%]" />
                <col className="w-[16%]" />
              </>
            ) : (
              <>
                <col className="w-[5.5%]" />
                <col className="w-[20.5%]" />
                <col className="w-[27%]" />
                <col className="w-[13%]" />
                <col className="w-[13%]" />
                <col className="w-[14.5%]" />
                <col className="w-[6.5%]" />
              </>
            )}
          </colgroup>
          <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-[11.5px] font-semibold uppercase tracking-[0.03em] border-b border-[#D2E4EE]">
            <tr>
              <th className="px-2 py-3 text-center font-bold whitespace-nowrap">
                Sl. No.
              </th>
              <th className="px-2.5 py-3 text-left font-bold whitespace-nowrap">
                GPS Part Number{' '}
                <span className="text-red-600 font-bold">*</span>
              </th>
              <th className="px-2.5 py-3 text-left font-bold whitespace-nowrap">
                Item Description &amp; Specification
              </th>
              <th className="px-2.5 py-3 text-left font-bold whitespace-nowrap">
                Present{' '}
                <span className="text-red-600 font-bold">*</span>
              </th>
              <th className="px-2.5 py-3 text-left font-bold whitespace-nowrap">
                Proposed{' '}
                <span className="text-red-600 font-bold">*</span>
              </th>
              <th className="px-2.5 py-3 text-left font-bold whitespace-nowrap">
                Remarks
              </th>
              {!readOnly && (
                <th className="px-2 py-3 text-center font-bold whitespace-nowrap">
                  Action
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200/75 bg-white">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={readOnly ? 6 : 7}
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
                      <span
                        className={`${
                          readOnly ? '' : 'mt-1.5 '
                        }inline-flex items-center justify-center w-7 h-7 rounded-md bg-blue-50 text-[#0f4c81] border border-blue-200/80 text-xs font-bold tabular-nums`}
                      >
                        {idx + 1}
                      </span>
                    </td>

                    <td className={cellPx}>
                      {readOnly ? (
                        <span className="font-mono text-xs font-semibold text-slate-800">
                          {row.gpsPartNumber}
                        </span>
                      ) : (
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
                      )}
                    </td>

                    <td className={cellPx}>
                      {readOnly ? (
                        <span className="text-slate-800">{row.itemDescriptionSpec}</span>
                      ) : (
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
                            placeholder="Auto-populated from Part Master (editable)"
                            className={`w-full h-10 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${
                              descErr ? 'border-red-500 bg-red-50' : rowInputBorder
                            }`}
                          />
                          {descErr && <p className="text-xs text-red-700 mt-1">{descErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className={cellPx}>
                      {readOnly ? (
                        <span className="text-slate-800">{row.presentValue}</span>
                      ) : (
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
                            className={`w-full h-10 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${
                              presErr ? 'border-red-500 bg-red-50' : rowInputBorder
                            }`}
                          />
                          {presErr && <p className="text-xs text-red-700 mt-1">{presErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className={cellPx}>
                      {readOnly ? (
                        <span className="font-medium text-navy-900">{row.proposedValue || '—'}</span>
                      ) : (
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
                            className={`w-full h-10 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${
                              propErr ? 'border-red-500 bg-red-50' : rowInputBorder
                            }`}
                          />
                          {propErr && <p className="text-xs text-red-700 mt-1">{propErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className={cellPx}>
                      {readOnly ? (
                        <span className="text-slate-600">{row.remarks || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          autoComplete="off"
                          aria-label={`Row ${idx + 1} Remarks`}
                          value={row.remarks}
                          onChange={(e) => handleFieldChange(idx, 'remarks', e.target.value)}
                          placeholder="Remarks"
                          className={`w-full h-10 rounded-lg border px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ${rowInputFocus} ${rowInputBorder}`}
                        />
                      )}
                    </td>

                    {!readOnly && (
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="mt-0.5 inline-flex items-center justify-center w-9 h-9 text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg border border-transparent hover:border-red-200 transition-colors"
                          aria-label={`Remove row ${idx + 1}`}
                          title="Remove row"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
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
