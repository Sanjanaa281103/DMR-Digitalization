import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Edit3, Eye, FileDown, Loader2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { downloadRequestPdf } from '../services/apiClient';
import { formatChangeNoDisplay, RequestStatusBadge } from './StatusBadge';
import { ChangeRequest, formatRequestTypeLabel, formatShortRequestTypeLabel } from '../types';

export const SHARED_REQUEST_TABLE_CLASS =
  'w-full min-w-[1140px] table-fixed divide-y divide-slate-200 text-sm';

/**
 * Shared column widths across ApprovalQueueTable and RequestListTable so
 * Change No., Request Type, Department, Items, Status, and Date align
 * identically on the dashboard (trailing action columns both total 20%).
 */
export const SHARED_REQUEST_TABLE_COLS = {
  changeNo: 'w-[17%]',
  requestType: 'w-[10%]',
  department: 'w-[18.5%]',
  items: 'w-[5.5%]',
  status: 'w-[14.5%]',
  date: 'w-[14.5%]',
  approvalActions: 'w-[20%]',
  listActions: 'w-[8.5%]',
  listPdf: 'w-[11.5%]'
} as const;

export function getRequestTypeConfig(type: string | null | undefined): {
  pillClasses: string;
  dotClasses: string;
} {
  if (type === 'Change') {
    return {
      pillClasses: 'bg-blue-50 text-[#0f4c81] border-blue-200/90',
      dotClasses: 'bg-[#185fa8]'
    };
  }
  if (type === 'Disuse') {
    return {
      pillClasses: 'bg-amber-50 text-amber-800 border-amber-200/90',
      dotClasses: 'bg-amber-600'
    };
  }
  return {
    pillClasses: 'bg-slate-100 text-slate-600 border-slate-200',
    dotClasses: 'bg-slate-400'
  };
}

interface RequestListTableProps {
  requests: ChangeRequest[];
}

export const RequestListTable: React.FC<RequestListTableProps> = ({ requests }) => {
  const { currentUser, canCreateRequest } = useAuth();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const handleDownloadPdf = async (req: ChangeRequest) => {
    if (downloadingId) return;
    setPdfError(null);
    setDownloadingId(req.id);
    try {
      await downloadRequestPdf(req.id, req.changeNo);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to download request PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="w-full overflow-x-auto">
      {pdfError && (
        <div
          role="alert"
          className="mx-4 mt-3 mb-1 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
            <span>{pdfError}</span>
          </span>
          <button
            type="button"
            onClick={() => setPdfError(null)}
            aria-label="Dismiss PDF error"
            className="text-red-700 hover:text-red-900 p-0.5 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <table className={SHARED_REQUEST_TABLE_CLASS}>
        <colgroup>
          <col className={SHARED_REQUEST_TABLE_COLS.changeNo} />
          <col className={SHARED_REQUEST_TABLE_COLS.requestType} />
          <col className={SHARED_REQUEST_TABLE_COLS.department} />
          <col className={SHARED_REQUEST_TABLE_COLS.items} />
          <col className={SHARED_REQUEST_TABLE_COLS.status} />
          <col className={SHARED_REQUEST_TABLE_COLS.date} />
          <col className={SHARED_REQUEST_TABLE_COLS.listActions} />
          <col className={SHARED_REQUEST_TABLE_COLS.listPdf} />
        </colgroup>
        <thead className="bg-gradient-to-r from-[#EEF5FB] to-[#EAF6F5] text-[#0F3554] text-xs uppercase tracking-wider border-b border-[#D2E4EE]">
          <tr>
            <th
              scope="col"
              className="pl-5 pr-2 py-3.5 align-middle text-left font-bold whitespace-nowrap"
            >
              Change No.
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Request Type
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Department
            </th>
            <th
              scope="col"
              className="px-2 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Items
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Status
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Updated
            </th>
            <th
              scope="col"
              className="px-1.5 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Actions
            </th>
            <th
              scope="col"
              className="pl-1.5 pr-4 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Download PDF
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/80 bg-white">
          {requests.map((req) => {
            const typeCfg = getRequestTypeConfig(req.requestType);
            const changeNoDisplay = formatChangeNoDisplay(req.status, req.changeNo);
            const updatedDisplay = new Date(req.updatedAt).toLocaleString();
            const canEditDraft =
              canCreateRequest &&
              req.requesterId === currentUser?.id &&
              (req.status === 'DRAFT' || req.status === 'RETURNED_FOR_CORRECTION');
            const targetPath = canEditDraft ? `/requests/${req.id}/edit` : `/requests/${req.id}`;
            const isDownloading = downloadingId === req.id;

            return (
              <tr
                key={req.id}
                className="h-[57px] bg-white hover:bg-slate-50/80 transition-colors"
              >
                <td className="pl-5 pr-2 py-3 align-middle whitespace-nowrap truncate">
                  <Link
                    to={targetPath}
                    title={changeNoDisplay}
                    className="inline-block max-w-full truncate align-middle text-navy-900 hover:text-[#185fa8] hover:underline"
                  >
                    {req.changeNo ? (
                      <span className="font-mono text-[13px] font-bold">{req.changeNo}</span>
                    ) : (
                      <span className="font-sans text-xs font-medium text-slate-500">
                        {changeNoDisplay}
                      </span>
                    )}
                  </Link>
                </td>
                <td className="px-2.5 py-3 align-middle text-center whitespace-nowrap">
                  <span
                    title={formatRequestTypeLabel(req.requestType)}
                    className={`inline-flex items-center justify-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold leading-none border ${typeCfg.pillClasses}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${typeCfg.dotClasses}`}
                      aria-hidden="true"
                    />
                    {formatShortRequestTypeLabel(req.requestType)}
                  </span>
                </td>
                <td
                  className="px-2.5 py-3 align-middle text-center text-[13px] text-slate-800 font-medium whitespace-nowrap truncate"
                  title={req.requesterDepartmentName}
                >
                  {req.requesterDepartmentName}
                </td>
                <td className="px-2 py-3 align-middle text-center whitespace-nowrap">
                  <span className="inline-flex items-center justify-center min-w-[30px] h-6 px-2 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-bold text-navy-900 tabular-nums leading-none">
                    {req.items.length}
                  </span>
                </td>
                <td className="px-2.5 py-3 align-middle text-center whitespace-nowrap">
                  <div className="flex items-center justify-center">
                    <RequestStatusBadge
                      status={req.status}
                      currentStage={req.currentStage}
                      approvalStages={req.approvalStages}
                      showLabel={false}
                    />
                  </div>
                </td>
                <td className="px-2.5 py-3 align-middle text-center text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                  {updatedDisplay}
                </td>
                <td className="px-1.5 py-3 align-middle text-center whitespace-nowrap">
                  <Link
                    to={targetPath}
                    className="w-[84px] h-8 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold leading-none shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35),inset_0_1px_0_rgba(255,255,255,0.2)] hover:shadow transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#185fa8]/35"
                  >
                    {canEditDraft ? (
                      <>
                        <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Edit</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>View</span>
                      </>
                    )}
                  </Link>
                </td>
                <td className="pl-1.5 pr-4 py-3 align-middle text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(req)}
                    disabled={Boolean(downloadingId)}
                    title={`Download PDF${req.changeNo ? ` (${req.changeNo})` : ''}`}
                    aria-label={`Download PDF for ${req.changeNo || req.id}`}
                    className="w-[84px] h-8 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-[#149689] to-[#0f766e] hover:from-[#0f8579] hover:to-[#0d625b] text-white text-xs font-semibold leading-none shadow-[0_2px_6px_-1px_rgba(15,118,110,0.32),inset_0_1px_0_rgba(255,255,255,0.2)] hover:shadow transition-all duration-150 whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488]/35"
                  >
                    {isDownloading ? (
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin text-white shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <FileDown
                        className="w-3.5 h-3.5 text-white shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>PDF</span>
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
