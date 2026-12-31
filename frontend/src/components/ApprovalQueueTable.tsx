import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {
  getRequestTypeConfig,
  SHARED_REQUEST_TABLE_CLASS,
  SHARED_REQUEST_TABLE_COLS
} from './RequestListTable';
import { formatChangeNoDisplay, RequestStatusBadge } from './StatusBadge';
import { ChangeRequest, formatRequestTypeLabel, formatShortRequestTypeLabel } from '../types';

interface ApprovalQueueTableProps {
  requests: ChangeRequest[];
}

export const ApprovalQueueTable: React.FC<ApprovalQueueTableProps> = ({ requests }) => {
  return (
    <div className="w-full overflow-x-auto">
      <table className={SHARED_REQUEST_TABLE_CLASS}>
        <colgroup>
          <col className={SHARED_REQUEST_TABLE_COLS.changeNo} />
          <col className={SHARED_REQUEST_TABLE_COLS.requestType} />
          <col className={SHARED_REQUEST_TABLE_COLS.department} />
          <col className={SHARED_REQUEST_TABLE_COLS.items} />
          <col className={SHARED_REQUEST_TABLE_COLS.status} />
          <col className={SHARED_REQUEST_TABLE_COLS.date} />
          <col className={SHARED_REQUEST_TABLE_COLS.approvalActions} />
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
              Submitted Date
            </th>
            <th
              scope="col"
              className="pl-1.5 pr-4 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/80 bg-white">
          {requests.map((req) => {
            const typeCfg = getRequestTypeConfig(req.requestType);
            const changeNoDisplay = formatChangeNoDisplay(req.status, req.changeNo);
            return (
              <tr key={req.id} className="h-[57px] bg-white hover:bg-slate-50/80 transition-colors">
                <td className="pl-5 pr-2 py-3 align-middle whitespace-nowrap truncate">
                  <Link
                    to={`/requests/${req.id}`}
                    className="inline-block max-w-full truncate align-middle text-navy-900 hover:text-[#185fa8] hover:underline"
                    title={changeNoDisplay}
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
                  {req.submittedAt ? new Date(req.submittedAt).toLocaleString() : '—'}
                </td>
                <td className="pl-1.5 pr-4 py-3 align-middle text-center whitespace-nowrap">
                  <Link
                    to={`/requests/${req.id}`}
                    className="h-8 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold leading-none shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35),inset_0_1px_0_rgba(255,255,255,0.2)] hover:shadow transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#185fa8]/35"
                  >
                    <span>Review &amp; Act</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
