'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AddEntryButton } from '@/components/common/AddEntryButton';
import {
  deleteLeaveRequest,
  getLeaveRequests,
  hrApproveLeaveRequest,
  LeaveRequest,
  rejectLeaveRequest,
} from '../../../src/api/leaveRequestsApi';
import TableActions from '@/components/common/TableActions';
import { reportError, retryAsync } from '@/lib/error-handling';
import { useAuthSession } from '@/stores/auth-store';
import {
  approveResignation,
  completeResignationOffboarding,
  getResignations,
  rejectResignation,
  Resignation,
  withdrawResignation,
} from '../../../src/api/resignationsApi';

const STATUS_COLORS: Record<string, string> = {
  PENDING_MANAGER: 'bg-amber-100 text-amber-700',
  PENDING_HR: 'bg-sky-100 text-sky-700',
  APPROVED: 'bg-purple-500 text-white',
  REJECTED: 'bg-red-500 text-white',
  CANCELLED: 'bg-slate-200 text-slate-700',
  SUBMITTED: 'bg-amber-100 text-amber-700',
  OFFBOARDING_SCHEDULED: 'bg-blue-100 text-blue-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
  WITHDRAWN: 'bg-slate-200 text-slate-700',
};

function formatDate(d: string | null) {
  if (!d) return '-';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function capitalize(s: string) {
  return s.charAt(0) + s.slice(1).toLowerCase();
}

function prettyStatus(s: string) {
  return s
    .toLowerCase()
    .split('_')
    .map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1))
    .join(' ');
}

function getLatestTrailText(req: LeaveRequest) {
  const latest = req.approvalTrail?.[req.approvalTrail.length - 1];
  if (!latest) return null;

  const label = latest.action
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  const reason = typeof latest.reason === 'string' && !/^(jsonnull|null|undefined)$/i.test(latest.reason.trim())
    ? latest.reason.trim()
    : null;
  return reason ? `${label} · ${reason}` : label;
}

function formatApprover(value: string | null) {
  if (!value) return null;
  const normalized = value.trim();
  if (!normalized || /^(jsonnull|null|undefined)$/i.test(normalized)) return null;

  const match = normalized.match(/^([A-Z_]+)(?::\d+)?(?:\s*\(Rejected\))?$/i);
  if (!match) return normalized;

  const role = match[1].toLowerCase().replaceAll('_', ' ');
  return `${role.replace(/\b\w/g, (letter) => letter.toUpperCase())} reviewer`;
}

export default function AllRequestsPage() {
  const router = useRouter();
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [resignations, setResignations] = useState<Resignation[]>([]);
  const [loading, setLoading]   = useState(true);
  const [search, setSearch]     = useState('');
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const role = useAuthSession().role;
  const canApprove = role === 'HR' || role === 'ADMIN' || role === 'SUPER_ADMIN';

  useEffect(() => {
    async function loadRequests() {
      try {
        const [leaveRows, resignationRows] = await Promise.all([
          retryAsync(() => getLeaveRequests(), 2, 200),
          retryAsync(() => getResignations(), 2, 200),
        ]);
        setRequests(leaveRows);
        setResignations(resignationRows);
      } catch (error) {
        reportError(error, 'Unable to load leave requests');
      } finally {
        setLoading(false);
      }
    }

    loadRequests();
  }, []);

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this leave request?')) return;
    await deleteLeaveRequest(id);
    setRequests((prev) => prev.filter((r) => r.id !== id));
  };

  const filtered = requests.filter((r) =>
    (r.employee?.name ?? '').toLowerCase().includes(search.toLowerCase()) ||
    r.leaveType.toLowerCase().includes(search.toLowerCase()) ||
    (r.requestType ?? 'LEAVE').toLowerCase().includes(search.toLowerCase())
  );
  const filteredResignations = resignations.filter((r) =>
    r.employee.name.toLowerCase().includes(search.toLowerCase()) ||
    r.reason.toLowerCase().includes(search.toLowerCase()) ||
    'resignation'.includes(search.toLowerCase())
  );
  const totalFiltered = filtered.length + filteredResignations.length;

  async function handleHrApprove(id: number) {
    setActionLoadingId(id);
    try {
      await hrApproveLeaveRequest(id);
      setRequests(await getLeaveRequests());
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleReject(id: number) {
    const reason = prompt('Rejection reason (optional):') ?? undefined;
    setActionLoadingId(id);
    try {
      await rejectLeaveRequest(id, reason);
      setRequests(await getLeaveRequests());
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleApprovalAction(id: number, action: string) {
    if (action === 'approve') await handleHrApprove(id);
    if (action === 'reject') await handleReject(id);
  }

  async function refreshResignations() {
    setResignations(await getResignations());
  }

  async function handleResignationAction(row: Resignation, action: string) {
    setActionLoadingId(-row.id);
    try {
      if (action === 'approve') {
        const confirmedLastWorkingDate = prompt('Confirmed last working date (YYYY-MM-DD):', row.proposedLastWorkingDate.slice(0, 10));
        if (!confirmedLastWorkingDate) return;
        const handover = prompt('Handover employee ID (optional):');
        await approveResignation(row.id, {
          confirmedLastWorkingDate,
          handoverEmployeeId: handover ? Number(handover) : undefined,
          disableAccessImmediately: false,
        });
      }
      if (action === 'reject') {
        const reason = prompt('Rejection reason:');
        if (!reason) return;
        await rejectResignation(row.id, reason);
      }
      if (action === 'withdraw') await withdrawResignation(row.id);
      if (action === 'complete') {
        if (!confirm('Complete offboarding and revoke this employee’s login access now?')) return;
        await completeResignationOffboarding(row.id);
      }
      await refreshResignations();
    } catch (error) {
      reportError(error, 'Unable to update resignation request');
      alert(error instanceof Error ? error.message : 'Unable to update resignation request');
    } finally {
      setActionLoadingId(null);
    }
  }

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-base font-semibold text-gray-800">All Requests</h1>
        <div className="flex items-center gap-2">
          <div className="relative">
            <svg className="absolute left-2.5 top-2 w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-7 pr-3 py-1.5 text-xs border border-gray-300 rounded focus:outline-none focus:border-orange-400 w-40"
            />
          </div>

          <AddEntryButton label="Add request" onClick={() => router.push('/dashboard/requests/add')} />
          <TableActions
            moduleKey="requests"
            rows={[...filtered, ...filteredResignations]}
            onRefresh={async () => {
              try {
                const [leaveRows, resignationRows] = await Promise.all([
                  getLeaveRequests(),
                  getResignations(),
                ]);
                setRequests(leaveRows);
                setResignations(resignationRows);
              } catch (error) {
                reportError(error, 'Unable to refresh requests');
              }
            }}
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-sm text-gray-400">Loading requests…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-500 uppercase tracking-wide">
                  <th className="px-4 py-3 text-left font-medium">Employee</th>
                  <th className="px-4 py-3 text-left font-medium">Request Type</th>
                  <th className="px-4 py-3 text-left font-medium">From</th>
                  <th className="px-4 py-3 text-left font-medium">To / Last Day</th>
                  <th className="px-4 py-3 text-left font-medium">Details</th>
                  <th className="px-4 py-3 text-left font-medium">Duration</th>
                  <th className="px-4 py-3 text-left font-medium">Reason</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-left font-medium">Applied On</th>
                  <th className="px-4 py-3 text-left font-medium">Approved By</th>
                  <th className="px-4 py-3 text-left font-medium w-56">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {totalFiltered === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-16 text-center text-gray-400 text-sm">
                      No requests found
                    </td>
                  </tr>
                ) : (
                  <>
                  {filtered.map((req) => (
                    <tr key={req.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 font-medium text-gray-800">
                        {req.employee?.name ?? '-'}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{req.requestType === 'WORK_FROM_HOME' ? 'Work from home' : 'Leave'}</td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(req.startDate)}</td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(req.endDate)}</td>
                      <td className="px-4 py-3 text-gray-600">{req.requestType === 'WORK_FROM_HOME' ? 'Remote work' : capitalize(req.leaveType)}</td>
                      <td className="px-4 py-3 text-gray-600">{req.duration === 'HALF_DAY' ? 'Half day (5 hrs/date)' : 'Full day'}</td>
                      <td className="px-4 py-3 text-gray-600 max-w-40 truncate">{req.reason ?? '-'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold ${STATUS_COLORS[req.status] ?? 'bg-gray-100 text-gray-600'}`}>
                          {prettyStatus(req.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(req.appliedOn)}</td>
                      <td className="px-4 py-3 text-gray-600">
                        <div className="font-medium text-gray-700">{formatApprover(req.approvedBy) ?? '—'}</div>
                        {getLatestTrailText(req) && (
                          <div className="mt-1 text-[11px] text-gray-400">{getLatestTrailText(req)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          {canApprove && !['APPROVED', 'REJECTED', 'CANCELLED'].includes(req.status) && (
                            <select
                              defaultValue=""
                              disabled={actionLoadingId === req.id}
                              onChange={(event) => {
                                const action = event.target.value;
                                event.target.value = '';
                                void handleApprovalAction(req.id, action);
                              }}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 shadow-sm outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:opacity-50"
                              aria-label={`Actions for leave request ${req.id}`}
                            >
                              <option value="">Choose action</option>
                              {(role === 'ADMIN' || role === 'SUPER_ADMIN' || req.status === 'PENDING_HR') && <option value="approve">Approve as {role === 'SUPER_ADMIN' ? 'Super Admin' : role}</option>}
                              <option value="reject">Reject as {role === 'SUPER_ADMIN' ? 'Super Admin' : role}</option>
                            </select>
                          )}
                          <button
                            onClick={() => handleDelete(req.id)}
                            className="text-xs text-red-500 hover:text-red-700"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredResignations.map((row) => (
                    <tr key={`resignation-${row.id}`} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3"><div className="font-medium text-gray-800">{row.employee.name}</div><div className="text-xs text-gray-400">{row.employee.department || row.employee.designation || ''}</div></td>
                      <td className="px-4 py-3 text-gray-600">Resignation</td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(row.resignationDate)}</td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(row.confirmedLastWorkingDate || row.proposedLastWorkingDate)}{!row.confirmedLastWorkingDate && <div className="text-[11px] text-gray-400">Proposed</div>}</td>
                      <td className="px-4 py-3 text-gray-600 max-w-40 truncate">{row.remarks || 'Offboarding request'}</td>
                      <td className="px-4 py-3 text-gray-400">—</td>
                      <td className="px-4 py-3 text-gray-600 max-w-40"><div className="truncate" title={row.reason}>{row.reason}</div>{row.rejectionReason && <div className="text-xs text-red-500 mt-1">{row.rejectionReason}</div>}</td>
                      <td className="px-4 py-3"><span className={`inline-flex px-2.5 py-1 rounded text-xs font-semibold ${STATUS_COLORS[row.status] ?? 'bg-gray-100 text-gray-600'}`}>{prettyStatus(row.status)}</span></td>
                      <td className="px-4 py-3 text-gray-600">{formatDate(row.createdAt)}</td>
                      <td className="px-4 py-3 text-gray-600">{row.reviewedBy?.name || '—'}</td>
                      <td className="px-4 py-3">
                        <select defaultValue="" disabled={actionLoadingId === -row.id || ['REJECTED', 'WITHDRAWN', 'COMPLETED'].includes(row.status)} onChange={(e) => { const action = e.target.value; e.target.value = ''; void handleResignationAction(row, action); }} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs disabled:opacity-50">
                          <option value="">Choose action</option>
                          {canApprove && row.status === 'SUBMITTED' && <><option value="approve">Approve</option><option value="reject">Reject</option></>}
                          {!canApprove && row.status === 'SUBMITTED' && <option value="withdraw">Withdraw</option>}
                          {canApprove && row.status === 'OFFBOARDING_SCHEDULED' && new Date(row.confirmedLastWorkingDate || row.proposedLastWorkingDate) <= new Date() && <option value="complete">Complete offboarding</option>}
                        </select>
                      </td>
                    </tr>
                  ))}
                  </>
                )}
              </tbody>
            </table>
            {totalFiltered > 0 && (
              <div className="px-4 py-2 border-t border-gray-100 text-xs text-gray-400">
                Showing {totalFiltered} of {requests.length + resignations.length}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
