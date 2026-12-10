import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Search, ChevronDown } from 'lucide-react';
import { partCatalogService } from '../services/partCatalogService';
import { ChangePointRow, PartCatalogItem } from '../types';

interface ChangePointTableProps {
  rows: ChangePointRow[];
  onChange: (nextRows: ChangePointRow[]) => void;
  fieldErrors?: Record<string, string>;
  readOnly?: boolean;
}

interface PartComboboxProps {
  rowIndex: number;
  value: string;
  catalog: PartCatalogItem[];
  hasError?: boolean;
  onSelect: (partNumber: string) => void;
}

const PartCombobox: React.FC<PartComboboxProps> = ({
  rowIndex,
  value,
  catalog,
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
          p.category.toLowerCase().includes(trimmed)
      )
    : catalog;

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          role="combobox"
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
          className={`w-full rounded border pl-8 pr-7 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600 ${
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
          className="mt-1 max-h-48 w-full overflow-y-auto rounded border border-slate-300 bg-white shadow-lg text-xs divide-y divide-slate-100"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-slate-500">No matching parts in Part Master</li>
          ) : (
            filtered.map((part) => (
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
                    part.gpsPartNumber === value ? 'bg-blue-50 font-semibold text-navy-900' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-navy-900">
                      {part.gpsPartNumber}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {part.category}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 truncate mt-0.5">
                    {part.descriptionSpec}
                  </div>
                </button>
              </li>
            ))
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
  readOnly = false
}) => {
  const [catalog, setCatalog] = useState<PartCatalogItem[]>([]);

  useEffect(() => {
    let active = true;
    partCatalogService
      .searchParts()
      .then((res) => {
        if (!active) return;
        setCatalog(res.parts);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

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
    key: keyof Pick<ChangePointRow, 'presentValue' | 'proposedValue' | 'remarks'>,
    value: string
  ) => {
    const updated = rows.map((row, idx) => (idx === index ? { ...row, [key]: value } : row));
    onChange(updated);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-navy-900">
            {readOnly ? 'Change Point Information' : '2. Change Point Information'}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a GPS Part Number from the Part Master to auto-populate Item Description &amp;
            Specification.
          </p>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-navy-800 hover:bg-navy-700 rounded-lg shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-navy-600/30"
          >
            <Plus className="w-4 h-4" />
            Add Row
          </button>
        )}
      </div>

      {fieldErrors['items'] && (
        <div
          role="alert"
          className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
        >
          {fieldErrors['items']}
        </div>
      )}

      <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-navy-900 text-white">
            <tr>
              <th className="px-3.5 py-3 text-left text-xs font-semibold uppercase tracking-wider w-16">
                Sl. No.
              </th>
              <th className="px-3.5 py-3 text-left text-xs font-semibold uppercase tracking-wider min-w-[240px]">
                GPS Part Number <span className="text-amber-300">*</span>
              </th>
              <th className="px-3.5 py-3 text-left text-xs font-semibold uppercase tracking-wider min-w-[240px]">
                Item Description &amp; Specification
              </th>
              <th className="px-3.5 py-3 text-left text-xs font-semibold uppercase tracking-wider min-w-[160px]">
                Present <span className="text-amber-300">*</span>
              </th>
              <th className="px-3.5 py-3 text-left text-xs font-semibold uppercase tracking-wider min-w-[160px]">
                Proposed
              </th>
              <th className="px-3.5 py-3 text-left text-xs font-semibold uppercase tracking-wider min-w-[160px]">
                Remarks
              </th>
              {!readOnly && (
                <th className="px-3.5 py-3 text-center text-xs font-semibold uppercase tracking-wider w-20">
                  Action
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200 bg-white">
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

                return (
                  <tr key={`${row.slNo}-${idx}`} className="align-top hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-semibold text-navy-900 whitespace-nowrap">
                      {idx + 1}
                    </td>

                    <td className="px-3 py-2">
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
                            hasError={Boolean(partErr)}
                            onSelect={(partNum) => handlePartSelect(idx, partNum)}
                          />
                          {partErr && <p className="text-xs text-red-700 mt-1">{partErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2">
                      {readOnly ? (
                        <span className="text-slate-800">{row.itemDescriptionSpec}</span>
                      ) : (
                        <div>
                          <input
                            type="text"
                            readOnly
                            aria-label={`Row ${idx + 1} Item Description & Specification`}
                            value={row.itemDescriptionSpec}
                            placeholder="Auto-populated from Part Master"
                            className={`w-full rounded border px-2.5 py-1.5 text-sm bg-slate-100 text-slate-700 cursor-not-allowed ${
                              descErr ? 'border-red-500' : 'border-slate-300'
                            }`}
                          />
                          {descErr && <p className="text-xs text-red-700 mt-1">{descErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2">
                      {readOnly ? (
                        <span className="text-slate-800">{row.presentValue}</span>
                      ) : (
                        <div>
                          <input
                            type="text"
                            aria-label={`Row ${idx + 1} Present`}
                            value={row.presentValue}
                            onChange={(e) =>
                              handleFieldChange(idx, 'presentValue', e.target.value)
                            }
                            placeholder="e.g. 10 Nos"
                            className={`w-full rounded border px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600 ${
                              presErr ? 'border-red-500 bg-red-50' : 'border-slate-300'
                            }`}
                          />
                          {presErr && <p className="text-xs text-red-700 mt-1">{presErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2">
                      {readOnly ? (
                        <span className="font-medium text-navy-900">{row.proposedValue || '—'}</span>
                      ) : (
                        <div>
                          <input
                            type="text"
                            aria-label={`Row ${idx + 1} Proposed`}
                            value={row.proposedValue}
                            onChange={(e) =>
                              handleFieldChange(idx, 'proposedValue', e.target.value)
                            }
                            placeholder="e.g. 40 Nos"
                            className={`w-full rounded border px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600 ${
                              propErr ? 'border-red-500 bg-red-50' : 'border-slate-300'
                            }`}
                          />
                          {propErr && <p className="text-xs text-red-700 mt-1">{propErr}</p>}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2">
                      {readOnly ? (
                        <span className="text-slate-600">{row.remarks || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          aria-label={`Row ${idx + 1} Remarks`}
                          value={row.remarks}
                          onChange={(e) => handleFieldChange(idx, 'remarks', e.target.value)}
                          placeholder="Remarks"
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
                        />
                      )}
                    </td>

                    {!readOnly && (
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="inline-flex items-center justify-center p-1.5 text-red-600 hover:bg-red-50 rounded border border-transparent hover:border-red-200"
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
