'use client';

import { useAuthSession } from '@/stores/auth-store';
import { canLoadPersonalAttendance } from '@/utils/auth/personal-attendance';

import React, { useState } from 'react';
import { useAttendanceToday, useAttendanceHistory, useCheckIn, useCheckOut } from '@/hooks/useEss';
import { getWorkHourBalances, startAttendanceBreak, stopAttendanceBreak, WorkHourBalances } from '@/api/attendanceApi';
import { formatDate } from '@/utils/dateUtils';
import { formatHoursDuration } from '@/lib/time-format';
import { AlertCircle, Clock } from 'lucide-react';
import ShootAttendanceButton, { shootAttendanceLabel } from '@/components/attendance/ShootAttendanceButton';

export default function ESSAttendancePage() {
  const session = useAuthSession();
  if (!canLoadPersonalAttendance(session)) return <p className="p-6 text-sm text-slate-600">This account has no personal employee profile. <a className="underline" href="/dashboard/attendance">Manage organization attendance</a></p>;
  return <EmployeeESSAttendancePage key={`${session.user?.id}:${session.organizationId}`} />;
}

function EmployeeESSAttendancePage() {
  const { data: today, loading: todayLoading, refetch: refetchToday } = useAttendanceToday();
  const { data: history, loading: historyLoading } = useAttendanceHistory();
  const { checkIn, loading: checkInLoading } = useCheckIn();
  const { checkOut, loading: checkOutLoading } = useCheckOut();
  const [breakLoading, setBreakLoading] = useState(false);
  const [balances, setBalances] = useState<WorkHourBalances | null>(null);

  const [showError, setShowError] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  React.useEffect(() => {
    let cancelled = false;
    getWorkHourBalances()
      .then((value) => { if (!cancelled) setBalances(value); })
      .catch(() => { if (!cancelled) setBalances(null); });
    return () => { cancelled = true; };
  }, []);

  const getErrorMessage = (error: unknown): string => {
    if (error instanceof Error) {
      return error.message;
    }

    return 'An unexpected error occurred.';
  };

  const handleCheckIn = async () => {
    try {
      await checkIn();
      setShowError(false);
      await refetchToday();
      setBalances(await getWorkHourBalances());
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err));
      setShowError(true);
      await refetchToday();
    }
  };

  const handleCheckOut = async () => {
    try {
      await checkOut();
      setShowError(false);
      await refetchToday();
      setBalances(await getWorkHourBalances());
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err));
      setShowError(true);
      await refetchToday();
    }
  };

  const handleBreak = async () => {
    setBreakLoading(true);
    try {
      if (today?.onBreak) await stopAttendanceBreak();
      else await startAttendanceBreak();
      setShowError(false);
      await refetchToday();
      setBalances(await getWorkHourBalances());
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err));
      setShowError(true);
      await refetchToday();
    } finally {
      setBreakLoading(false);
    }
  };

  const isCheckedIn =
    Boolean(today?.activeSession) || today?.status === 'CHECKED_IN';
  const isFlexible = today?.shift?.type === 'FLEXIBLE';
  const breakAction = (
    <button
      onClick={handleBreak}
      disabled={todayLoading || !today || checkInLoading || checkOutLoading || breakLoading || !(today?.capabilities?.canBreak ?? isCheckedIn)}
      className={`flex-1 py-3 px-4 rounded-lg font-medium flex items-center justify-center gap-2 disabled:bg-gray-300 ${
        isFlexible
          ? 'bg-teal-700 text-white hover:bg-teal-800'
          : 'bg-amber-500 text-white hover:bg-amber-600'
      }`}
    >
      <Clock className="w-5 h-5" />
      {breakLoading ? 'Updating...' : today?.onBreak ? 'End Break' : 'Start Break'}
    </button>
  );

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-6 py-6">
          <h1 className="text-2xl font-bold text-gray-900">Attendance Management</h1>
          <p className="text-gray-600 text-sm mt-1">Track your daily check-in and check-out</p>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-6 py-8">
        {/* Error Alert */}
        {showError && (
          <div className="mb-6 bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 mt-0.5" />
            <div>
              <p className="font-semibold text-red-900">Error</p>
              <p className="text-red-700 text-sm">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Today's Status Card */}
        {todayLoading ? (
          <div className="bg-white rounded-lg border border-gray-200 p-6 animate-pulse h-64"></div>
        ) : (
          <div className="bg-white rounded-lg border border-gray-200 p-6 mb-8">
            <h2 className="text-lg font-semibold text-gray-900 mb-6">Today&apos;s Attendance</h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
              {/* Status */}
              <div className="border-l-4 border-blue-600 pl-4">
                <p className="text-xs text-gray-600 uppercase mb-1">Status</p>
                <p className="text-2xl font-bold text-gray-900">
                  {today?.isShootDay
                    ? shootAttendanceLabel(today.shootDuration, Boolean(today.checkIn))
                    : today?.status === 'NOT_CHECKED_IN'
                    ? 'Not Checked In'
                    : today?.status === 'CHECKED_IN'
                    ? 'Checked In'
                    : 'Checked Out'}
                </p>
              </div>

              {/* Check-in Time */}
              {today?.checkIn && (
                <div className="border-l-4 border-green-600 pl-4">
                  <p className="text-xs text-gray-600 uppercase mb-1">Check-in Time</p>
                  <p className="text-2xl font-bold text-gray-900">
                    {new Date(today.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}
                  </p>
                </div>
              )}

              {/* Check-out Time */}
              {today?.checkOut && (
                <div className="border-l-4 border-orange-600 pl-4">
                  <p className="text-xs text-gray-600 uppercase mb-1">Check-out Time</p>
                  <p className="text-2xl font-bold text-gray-900">
                    {new Date(today.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}
                  </p>
                </div>
              )}
            </div>

            {/* Additional Info */}
            {today && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 pt-6 border-t border-gray-200">
                <div>
                  <p className="text-xs text-gray-600 uppercase">Attendance Hours</p>
                  <p className="text-lg font-bold text-gray-900">
                    {formatHoursDuration(today.attendanceHours ?? today.workingHours ?? 0)}
                  </p>
                </div>
                {today.lateMinutes !== undefined && today.lateMinutes > 0 && (
                  <div className="bg-yellow-50 rounded p-3">
                    <p className="text-xs text-yellow-800 uppercase">Late Minutes</p>
                    <p className="text-lg font-bold text-yellow-600">{today.lateMinutes} mins</p>
                  </div>
                )}
                {today.overtimeHours !== undefined && today.overtimeHours > 0 && (
                  <div className="bg-purple-50 rounded p-3">
                    <p className="text-xs text-purple-800 uppercase">Overtime</p>
                    <p className="text-lg font-bold text-purple-600">
                      {formatHoursDuration(today.overtimeHours)}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Shift Info */}
            {today?.shift && (
              <div className="bg-gray-50 rounded-lg p-4 mb-6">
                <h3 className="font-semibold text-gray-900 mb-3">Assigned Shift</h3>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <p className="text-xs text-gray-600">Name</p>
                    <p className="text-sm font-medium text-gray-900">{today.shift.name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600">Start Time</p>
                    <p className="text-sm font-medium text-gray-900">{today.shift.startTime}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600">End Time</p>
                    <p className="text-sm font-medium text-gray-900">{today.shift.endTime}</p>
                  </div>
                </div>
              </div>
            )}

            {today?.breaks && today.breaks.length > 0 && (
              <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs font-semibold uppercase text-amber-900">Today&apos;s breaks</p>
                <ul className="mt-2 space-y-1 text-sm text-amber-900">
                  {today.breaks.map((interval) => {
                    const start = new Date(interval.startedAt);
                    const end = interval.endedAt ? new Date(interval.endedAt) : null;
                    const durationHours = end ? Math.max(0, end.getTime() - start.getTime()) / 3600000 : null;
                    return (
                      <li key={interval.startedAt}>
                        {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        {' - '}{end?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) ?? 'In progress'}
                        {durationHours !== null && <> · {formatHoursDuration(durationHours)}</>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {today?.activeAttendance?.message && <p role="alert">{today.activeAttendance.message}</p>}
            {/* Action Buttons */}
            <div className="flex gap-3">
              {isFlexible && breakAction}
              <button
                onClick={handleCheckIn}
                disabled={todayLoading || !today || checkInLoading || checkOutLoading || breakLoading || !(today?.capabilities?.canCheckIn ?? !isCheckedIn)}
                className={`flex-1 py-3 px-4 rounded-lg font-medium disabled:bg-gray-300 flex items-center justify-center gap-2 ${isFlexible ? 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50' : 'bg-green-600 text-white hover:bg-green-700'}`}
              >
                <Clock className="w-5 h-5" />
                {checkInLoading ? 'Checking In...' : 'Check In'}
              </button>
              <button
                onClick={handleCheckOut}
                disabled={todayLoading || !today || checkInLoading || checkOutLoading || breakLoading || !(today?.capabilities?.canCheckOut ?? isCheckedIn)}
                className={`flex-1 py-3 px-4 rounded-lg font-medium disabled:bg-gray-300 flex items-center justify-center gap-2 ${isFlexible ? 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50' : 'bg-red-600 text-white hover:bg-red-700'}`}
              >
                <Clock className="w-5 h-5" />
                {checkOutLoading ? 'Checking Out...' : 'Check Out'}
              </button>
              {!isFlexible && breakAction}
            </div>
            <div className="mt-3">
              <ShootAttendanceButton
                shootDuration={today?.shootDuration}
                hasOfficeAttendance={Boolean(today?.checkIn)}
                disabled={todayLoading || checkInLoading || checkOutLoading || breakLoading || Boolean(today?.checkOut)}
                onSaved={async () => { await refetchToday(); setBalances(await getWorkHourBalances()); }}
                onError={(message) => { setErrorMsg(message); setShowError(true); }}
              />
            </div>
          </div>
        )}

        <section className="mb-8 grid gap-4 sm:grid-cols-2" aria-label="Work-hour progress">
          {(['week', 'month'] as const).map((period) => {
            const balance = balances?.[period];
            if (!balance) return null;
            const label = period === 'week' ? 'This week' : 'Month to date';
            const isFlexible = balance.flexible === true;
            return (
              <div key={period} className="flex items-center gap-4 rounded-lg border border-gray-200 bg-white p-5">
                <div
                  className="relative grid h-18 w-18 shrink-0 place-items-center rounded-full"
                  style={{ background: `conic-gradient(#059669 ${balance.progressPercent}%, #e5e7eb ${balance.progressPercent}% 100%)` }}
                  role="progressbar"
                  aria-label={`${label} hours completed`}
                  aria-valuenow={balance.progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="grid h-13 w-13 place-items-center rounded-full bg-white text-sm font-bold text-gray-900">
                    {balance.completedHours.toFixed(1)}
                  </div>
                </div>
                <div className="min-w-0">
                  <h2 className="font-semibold text-gray-900">{label}</h2>
                  {isFlexible ? (
                    <>
                      <p className="mt-1 text-sm text-gray-600">{balance.workingDayEquivalents?.toFixed(2) ?? '0.00'} working days earned from credited work</p>
                      <p className="mt-1 text-sm text-gray-600">{balance.activeDays ?? 0} active dates · {formatHoursDuration(balance.remainingHours)} to next day</p>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-sm text-gray-600">of {formatHoursDuration(balance.requiredHours)} scheduled</p>
                      <p className="mt-1 text-sm text-gray-600">{balance.remainingHours > 0 ? `${formatHoursDuration(balance.remainingHours)} remaining` : 'Hours target complete'}</p>
                    </>
                  )}
                  <p className="mt-1 text-sm text-gray-600">Breaks: {formatHoursDuration(balance.breakHours)}</p>
                  {!isFlexible && balance.fullPeriodRequiredHours !== undefined && <p className="mt-1 text-sm text-gray-600">Full month: {formatHoursDuration(balance.fullPeriodRequiredHours)}</p>}
                </div>
              </div>
            );
          })}
        </section>

        {/* Attendance History */}
        <div className="bg-white rounded-lg border border-gray-200 p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-6">Recent Attendance</h2>

          {historyLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-gray-100 rounded animate-pulse"></div>
              ))}
            </div>
          ) : history && history.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold text-gray-900">Date</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-900">Status</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-900">Check-in</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-900">Check-out</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-900">Hours</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-900">Late</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {history.map((record, idx) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        {formatDate(new Date(record.date))}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                          record.status === 'PRESENT'
                            ? 'bg-green-100 text-green-800'
                            : record.status === 'ABSENT'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-yellow-100 text-yellow-800'
                        }`}>
                          {record.isShootDay
                            ? shootAttendanceLabel(record.shootDuration, Boolean(record.checkIn))
                            : record.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {record.checkIn ? new Date(record.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }) : '-'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {record.checkOut ? new Date(record.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }) : '-'}
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {record.attendanceHours != null || record.workingHours != null
                          ? formatHoursDuration(record.attendanceHours ?? record.workingHours ?? 0)
                          : '-'}
                      </td>
                      <td className="px-4 py-3">
                        {record.lateMinutes > 0 ? (
                          <span className="inline-flex items-center px-2 py-1 rounded bg-yellow-100 text-yellow-800 text-xs font-medium">
                            {record.lateMinutes} mins
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-center text-gray-600 py-8">No attendance records found</p>
          )}
        </div>
      </div>
    </div>
  );
}
