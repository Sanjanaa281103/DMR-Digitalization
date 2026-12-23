import React from 'react';
import { Link } from 'react-router-dom';
import { Edit3, Eye } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatChangeNoDisplay, RequestStatusBadge } from './StatusBadge';
import { ChangeRequest } from '../types';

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

  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full min-w-[1080px] table-fixed divide-y divide-slate-200 text-sm">
        <colgroup>
          <col className="w-[17%]" />
          <col className="w-[11%]" />
          <col className="w-[12%]" />
          <col className="w-[7.5%]" />
          <col className="w-[23%]" />
          <col className="w-[16.5%]" />
          <col className="w-[13%]" />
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
              className="px-2.5 py-3.5 align-middle text-left font-bold whitespace-nowrap"
            >
              Request Type
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-left font-bold whitespace-nowrap"
            >
              Department
            </th>
            <th
              scope="col"
              className="pl-1 pr-3.5 py-3.5 align-middle text-center font-bold whitespace-nowrap"
            >
              Items
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-left font-bold whitespace-nowrap"
            >
              Status
            </th>
            <th
              scope="col"
              className="px-2.5 py-3.5 align-middle text-left font-bold whitespace-nowrap"
            >
              Updated
            </th>
            <th
              scope="col"
              className="pl-2 pr-5 py-3.5 align-middle text-right font-bold whitespace-nowrap"
            >
              <span className="inline-block w-[116px] text-center">Actions</span>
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

            return (
              <tr
                key={req.id}
                className="bg-white hover:bg-slate-50/80 transition-colors"
              >
                <td className="pl-5 pr-2 py-3.5 align-middle whitespace-nowrap truncate">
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
                <td className="px-2.5 py-3.5 align-middle text-left whitespace-nowrap">
                  <span
                    className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${typeCfg.pillClasses}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${typeCfg.dotClasses}`}
                      aria-hidden="true"
                    />
                    {req.requestType || '—'}
                  </span>
                </td>
                <td
                  className="px-2.5 py-3.5 align-middle text-[13px] text-slate-800 font-medium whitespace-nowrap truncate"
                  title={req.requesterDepartmentName}
                >
                  {req.requesterDepartmentName}
                </td>
                <td className="pl-1 pr-3.5 py-3.5 align-middle text-center whitespace-nowrap">
                  <span className="inline-flex items-center justify-center min-w-[30px] h-6 px-2 rounded-md bg-slate-100 border border-slate-200/80 text-xs font-bold text-navy-900 tabular-nums">
                    {req.items.length}
                  </span>
                </td>
                <td className="px-2.5 py-3.5 align-middle whitespace-nowrap">
                  <RequestStatusBadge
                    status={req.status}
                    currentStage={req.currentStage}
                    approvalStages={req.approvalStages}
                  />
                </td>
                <td className="px-2.5 py-3.5 align-middle text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                  {updatedDisplay}
                </td>
                <td className="pl-2 pr-5 py-3.5 align-middle text-right whitespace-nowrap">
                  <Link
                    to={targetPath}
                    className="w-[116px] h-7 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-md bg-gradient-to-b from-[#1e73c6] to-[#125296] hover:from-[#1963ab] hover:to-[#0d4078] text-white text-xs font-semibold shadow-[0_2px_6px_-1px_rgba(18,82,150,0.35)] hover:shadow transition-all duration-150 whitespace-nowrap shrink-0"
                  >
                    {canEditDraft ? (
                      <>
                        <Edit3 className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Edit</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>View</span>
                      </>
                    )}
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
