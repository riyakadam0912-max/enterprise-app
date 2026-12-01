'use client';

import { AttendanceDateTimeInput } from '@/components/common/AttendanceDateTimeInput';
import { AddEntryButton } from '@/components/common/AddEntryButton';

import Link from 'next/link';
import AttendanceDialog from '@/components/common/AttendanceDialog';
import { changedInstant, dateTimeInZone, instantFromZone, csvCell, shiftNumber } from '@/lib/attendance-format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock3, Pencil, Trash2, UsersRound, X } from 'lucide-react';
import { refreshAttendanceViews } from '@/lib/attendance-refresh';
import { recoverAttendanceSession, getAttendanceJobStatus, AttendanceJobStatus, getAttendanceSessions, correctAttendanceSession, AttendanceSessionRecord, assignShift, AttendanceRecord, AttendanceStatus, createAttendanceForEmployeeDate, createHoliday, createShift, DailyTaskWorkSummary, deleteHoliday, deleteShift, getHolidays, getMonthlyAttendanceReport, getMyAttendanceHistory, getMyTaskWorkSummary, getShifts, getTeamWeeklyWorkHours, getWorkHourBalances, HolidayRecord, MyAttendanceResponse, ShiftRecord, startAttendanceBreak, stopAttendanceBreak, TeamWeeklyWorkHours, updateHoliday, updateShift, WorkHourBalances, MonthlyAttendanceReportResponse } from '@/api/attendanceApi';
import ShootAttendanceButton from '@/components/attendance/ShootAttendanceButton';
import { useAttendance, useCheckIn, useCheckOut, useMyAttendanceSnapshot, useTodayAttendance, useUpdateAttendance } from '@/hooks/useAttendance';
import { useEmployees } from '@/hooks/useEmployees';
import TableActions from '@/components/common/TableActions';
import { reportError } from '@/lib/error-handling';
import { useAuth } from '@/providers/AuthProvider';
import { canLoadPersonalAttendance } from '@/utils/auth/personal-attendance';
import { useAuthSession } from '@/stores/auth-store';
import { formatHoursDuration, formatTime, formatShiftTime, formatShiftRange } from '@/lib/time-format';

const STATUS_STYLES: Record<AttendanceStatus, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ABSENT: 'bg-red-50 text-red-700 border-red-200',
  LEAVE: 'bg-sky-50 text-sky-700 border-sky-200',
  HOLIDAY: 'bg-teal-50 text-teal-700 border-teal-200',
  HALF_DAY: 'bg-amber-50 text-amber-700 border-amber-200',
  WEEKLY_OFF: 'bg-violet-50 text-violet-700 border-violet-200',
  UPCOMING: 'bg-slate-50 text-slate-600 border-slate-200',
  NOT_STARTED: 'bg-slate-50 text-slate-600 border-slate-200',
  NOT_SCHEDULED: 'bg-slate-50 text-slate-600 border-slate-200',
};

type MonthlyReportStatus = AttendanceStatus | 'LATE' | '';

function todayString() {
  const date = new Date();
  return todayStringForDate(date);
}

function todayStringForDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function weekRangeForOffset(offset: number) {
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + offset * 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return { start, end, key: todayStringForDate(start) };
}

function formatWeekRange(start: Date, end: Date) {
  const sameYear = start.getFullYear() === end.getFullYear();
  return `${start.toLocaleDateString([], { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' })} – ${end.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

function formatHireDate(value: string | null) {
  if (!value) return 'Hire date missing';
  return `Eligible from ${new Date(value).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

// Kept for backward compatibility, but uses the 12-hour format function
function _formatTimeForDisplay(value: string | null) {
  return formatTime(value);
}

function formatShiftRangeForDisplay(row: AttendanceRecord) {
  const details = row.shiftDetails;
  if (!details) return 'Unassigned';
  if (!details.startTime || !details.endTime) return `${details.name} (${details.type})`;
  return formatShiftRange(details.startTime, details.endTime);
}

function formatLateDuration(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

function formatAttendanceTime(value: string, timezone?: string) {
  return new Intl.DateTimeFormat([], {
    timeZone: timezone || undefined,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(value));
}

function isShiftFormComplete(shift: { name: string; startTime: string; endTime: string; type?: string }) {
  return Boolean(shift.name.trim() && (shift.type === 'FLEXIBLE' || (shift.startTime && shift.endTime)));
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function workingDaysForShift(shift: { workingDays?: number[]; weeklyHolidayDay?: number }) {
  return shift.workingDays ?? [0, 1, 2, 3, 4, 5, 6].filter((day) => day !== (shift.weeklyHolidayDay ?? 0));
}

function formatWorkingDays(days: number[]) {
  return days.map((day) => WEEKDAY_LABELS[day]).join(', ');
}

function formatHolidayRange(holiday: HolidayRecord) {
  const startValue = typeof holiday.startDate === 'string' ? holiday.startDate : '';
  const endValue = typeof holiday.endDate === 'string' ? holiday.endDate : startValue;
  if (!startValue || !endValue) return 'Dates unavailable';

  const format = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const startDate = format(startValue);
  return startValue.slice(0, 10) === endValue.slice(0, 10)
    ? startDate
    : `${startDate} – ${format(endValue)}`;
}

function formatDateInput(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

function StatCard({ label, value, tone, icon }: { label: string; value: number | string; tone: string; icon: string }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 px-5 py-4">
      <div className="flex items-center justify-between mb-3">
        <span className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${tone}`}>{icon}</span>
        <span className="text-3xl font-semibold text-slate-900">{value}</span>
      </div>
      <p className="text-sm text-slate-500">{label}</p>
    </div>
  );
}

function DashboardMetricCard({
  label,
  value,
  description,
  tone,
  icon,
  active = false,
  onClick,
}: {
  label: string;
  value: number | string;
  description: string;
  tone: string;
  icon: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl text-lg ${tone}`}>{icon}</span>
        <span className="text-2xl font-semibold text-slate-900">{value}</span>
      </div>
      <p className="mt-3 text-sm font-semibold text-slate-800">{label}</p>
      <p className="mt-1 text-xs text-slate-500">{description}</p>
    </>
  );

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-2xl border bg-white px-4 py-4 text-left shadow-sm transition hover:border-orange-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-orange-400 ${
        active ? 'border-orange-400 ring-2 ring-orange-100' : 'border-slate-200'
      }`}
    >
      {content}
    </button>
  ) : (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-sm">
      {content}
    </div>
  );
}

function StatusBadge({ status }: { status: AttendanceStatus }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full border text-xs font-semibold ${STATUS_STYLES[status]}`}>
      {status === 'HALF_DAY' ? 'Half Day' : status === 'WEEKLY_OFF' ? 'Weekly Holiday' : status === 'HOLIDAY' ? 'Corporate Holiday' : status.replace('_', ' ')}
    </span>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="px-6 py-14 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-50 text-2xl text-orange-500 shadow-sm">
        ○
      </div>
      <h3 className="mt-4 text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
    </div>
  );
}

function WorkHourProgress({ label, balance }: { label: string; balance: WorkHourBalances['week'] | undefined }) {
  if (!balance) return null;
  const isFlexible = balance.flexible === true;
  const taskWorkHours = balance.taskWorkHours ?? 0;
  const monthlyTarget = balance.fullPeriodRequiredHours;
  const targetHours = monthlyTarget ?? balance.requiredHours;
  const flexibleWorkdayHours = balance.workdayHours ?? 8;
  const flexibleRemainderHours = taskWorkHours % flexibleWorkdayHours;
  const progressPercent = isFlexible
    ? taskWorkHours > 0 && flexibleRemainderHours === 0
      ? 100
      : (flexibleRemainderHours / flexibleWorkdayHours) * 100
    :
    targetHours > 0
      ? Math.min(100, Math.max(0, (taskWorkHours / targetHours) * 100))
      : 100;
  const remainingHours = Math.max(0, targetHours - taskWorkHours);
  const isFullMonthTarget = monthlyTarget !== undefined;
  const flexibleRemaining = flexibleWorkdayHours - flexibleRemainderHours;

  return (
    <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white/90 px-4 py-3">
      <div
        className="relative grid h-16 w-16 shrink-0 place-items-center rounded-full"
        style={{ background: `conic-gradient(#10b981 ${progressPercent}%, #e2e8f0 ${progressPercent}% 100%)` }}
        role="progressbar"
        aria-label={
          isFlexible
            ? `${formatHoursDuration(taskWorkHours)} task hours, ${(balance.taskWorkWorkingDayEquivalents ?? taskWorkHours / flexibleWorkdayHours).toFixed(2)} working days earned`
            : `${label} task hours against ${targetHours.toFixed(2)} hour target`
        }
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="grid h-12 w-12 place-items-center rounded-full bg-white text-sm font-bold text-slate-900">
          {formatHoursDuration(taskWorkHours)}
        </div>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        {isFlexible ? (
          <>
            <p className="mt-1 text-xs font-medium text-slate-600">
              {(balance.taskWorkWorkingDayEquivalents ?? taskWorkHours / flexibleWorkdayHours).toFixed(2)} working days earned from task time
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {balance.taskWorkActiveDays ?? 0} active dates · {formatHoursDuration(flexibleRemaining)} to next day
            </p>
          </>
        ) : (
        <p className="mt-1 text-xs font-medium text-slate-600">
          of {formatHoursDuration(targetHours)} {isFullMonthTarget ? 'full-month target' : 'scheduled'}
        </p>
        )}
        {!isFlexible && (
        <p className="mt-1 text-xs text-slate-500">
          {remainingHours > 0
            ? `${formatHoursDuration(remainingHours)} remaining`
            : 'Hours target complete'}
        </p>
        )}
        <p className="mt-1 text-xs text-slate-500">Breaks: {formatHoursDuration(balance.breakHours)}</p>
        {!isFlexible && isFullMonthTarget && (
          <p className="mt-1 text-xs text-slate-500">
            {formatHoursDuration(balance.requiredHours)} scheduled through today
          </p>
        )}
      </div>
    </div>
  );
}

function DailyTaskWorkCard({ enabled }: { enabled: boolean }) {
  const [summary, setSummary] = useState<DailyTaskWorkSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      try {
        const result = await getMyTaskWorkSummary();
        if (!cancelled) {
          setSummary(result);
          setError(null);
        }
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : 'Unable to load today’s task time.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [enabled, refreshCount]);

  if (!enabled) return null;
  if (!summary) {
    return (
      <section className="flex min-h-64 flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Today’s work</p>
        <h3 className="mt-1 text-lg font-semibold text-slate-900">Task time progress</h3>
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          {loading ? (
            <>
              <span className="h-10 w-10 animate-spin rounded-full border-2 border-slate-200 border-t-teal-700" aria-hidden="true" />
              <p className="mt-3 text-sm text-slate-500">Loading today’s task time…</p>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-600">{error ?? 'Today’s task time is not available.'}</p>
              <button
                type="button"
                onClick={() => { setLoading(true); setRefreshCount((count) => count + 1); }}
                className="mt-3 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Try again
              </button>
            </>
          )}
        </div>
      </section>
    );
  }

  const isFlexible = summary.shiftType === 'FLEXIBLE';
  const target = isFlexible
    ? (summary.workdayHours ?? 8) * 3600
    : summary.scheduledSeconds || 8 * 3600;
  const taskSeconds = summary.taskWorkSeconds;
  const cycleSeconds = target > 0 ? taskSeconds % target : taskSeconds;
  const completedWorkdays = target > 0 ? Math.floor(taskSeconds / target) : 0;
  const circumference = 2 * Math.PI * 40;
  const taskLength = target > 0 ? circumference * cycleSeconds / target : 0;
  const taskPercent = target > 0 ? Math.min(100, Math.round(cycleSeconds / target * 100)) : 0;
  const targetRemaining = target > 0 ? target - cycleSeconds : 0;

  return (
    <section className="flex h-full flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Today’s work</p>
          <h3 className="mt-1 text-lg font-semibold text-slate-900">Task time progress</h3>
        </div>
        {summary.activeTimer && (
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            Live
          </span>
        )}
      </div>
      <div className="mt-5 grid flex-1 content-center gap-5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center">
        <div
          role="img"
          aria-label={`${formatHoursDuration(taskSeconds / 3600)} total task time; ${formatHoursDuration(cycleSeconds / 3600)} of ${formatHoursDuration(target / 3600)} in the current workday cycle`}
          className="relative grid h-32 w-32 shrink-0 place-items-center"
        >
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90">
            <circle cx="50" cy="50" r="40" fill="none" stroke="#e2e8f0" strokeWidth="8" />
            <circle
              cx="50" cy="50" r="40" fill="none" stroke="#0f766e" strokeWidth="8"
              strokeDasharray={`${taskLength} ${circumference}`}
              strokeLinecap="round"
            />
          </svg>
          <div className="text-center">
            <p className="text-lg font-semibold leading-tight text-slate-900">{formatHoursDuration(cycleSeconds / 3600)}</p>
            <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">this cycle</p>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="inline-flex items-center gap-2 text-slate-600"><span className="h-2 w-2 rounded-full bg-teal-700" />Total task time</span>
            <span className="font-semibold tabular-nums text-slate-900">{formatHoursDuration(taskSeconds / 3600)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-sm">
            <span className="text-slate-500">
              {completedWorkdays} full workday{completedWorkdays === 1 ? '' : 's'} completed
            </span>
            <span className="font-medium tabular-nums text-slate-700">
              {target > 0
                ? `${formatHoursDuration(targetRemaining / 3600)} to next workday`
                : 'No workday target'}
            </span>
          </div>
          {summary.activeTimer && (
            <p className="truncate text-xs text-slate-500">Tracking: {summary.activeTimer.taskName}</p>
          )}
          <p className="text-xs text-slate-400">
            {isFlexible
              ? `${formatHoursDuration(target / 3600)} = 1 working day`
              : `${formatHoursDuration(summary.attendanceWorkedSeconds / 3600)} attended of ${formatHoursDuration(target / 3600)} scheduled`}
          </p>
          {error && <p className="text-xs text-rose-600">Could not refresh live time: {error}</p>}
          <span className="sr-only">Current workday cycle is {taskPercent}% complete.</span>
        </div>
      </div>
    </section>
  );
}

function EmployeeAttendancePanel(props: {
  name: string;
  employeeId: number | null;
  accountLinked: boolean;
  helperError: string | null;
  row: AttendanceRecord | null;
  activeSession: MyAttendanceResponse['activeSession'];
  activeAttendance: MyAttendanceResponse['activeAttendance'];
  capabilities: MyAttendanceResponse['capabilities'];
  reviewHref?: string;
  calendarDate?: string;
  attendanceLoading: boolean;
  checkInLoading: boolean;
  checkOutLoading: boolean;
  breakActionLoading: boolean;
  onRefresh: () => void;
  onCheckIn: () => void;
  onCheckOut: () => void;
  onBreakAction: () => void;
  onShootSaved: () => void | Promise<void>;
  onShootError: (message: string) => void;
}) {
  const { name, employeeId, accountLinked, helperError, row, activeSession, attendanceLoading, checkInLoading, checkOutLoading, breakActionLoading, onCheckIn, onCheckOut, onBreakAction } = props;
  const hasActiveSession = Boolean(activeSession);
  const needsReview = props.activeAttendance?.kind === 'REVIEW_REQUIRED';
  const actionsUnavailable = attendanceLoading || needsReview || checkInLoading || checkOutLoading || breakActionLoading;
  const hasCheckedIn = Boolean(activeSession?.startedAt ?? row?.checkIn);
  const hasCheckedOut = !hasActiveSession && Boolean(row?.checkOut);
  const isFlexible =
    Boolean(activeSession) ||
    (activeSession?.shiftDetails ?? row?.shiftDetails)?.type === 'FLEXIBLE';
  const checkInTime = activeSession?.startedAt ?? row?.checkIn ?? null;
  const checkOutTime = hasActiveSession ? null : row?.checkOut ?? null;
  const breaks = activeSession?.breaks ?? row?.breaks ?? [];
  const onBreak = activeSession
    ? activeSession.breaks.some((interval) => interval.endedAt === null)
    : row?.onBreak;
  const canCheckIn = props.capabilities?.canCheckIn ?? (isFlexible
    ? !hasActiveSession && (!hasCheckedIn || hasCheckedOut)
    : !hasCheckedIn);
  const breakAction = (
    <button
      onClick={onBreakAction}
      disabled={
        !accountLinked ||
        actionsUnavailable ||
        props.capabilities?.canBreak === false ||
        (isFlexible
          ? !hasActiveSession
          : !hasCheckedIn || hasCheckedOut) ||
        breakActionLoading
      }
      className={`rounded-2xl px-4 py-3 text-sm font-semibold shadow-sm disabled:cursor-not-allowed disabled:opacity-50 ${
        isFlexible
          ? 'bg-teal-700 text-white hover:bg-teal-800'
          : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
      }`}
    >
      {breakActionLoading
        ? 'Updating…'
        : onBreak
          ? 'End Break'
          : 'Start Break'}
    </button>
  );

  return (
    <section className={`rounded-3xl border p-5 shadow-sm ${isFlexible ? 'border-teal-100 bg-linear-to-br from-teal-50/70 via-white to-white' : 'border-slate-200 bg-white'}`}>
      <div className="flex flex-col gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Your day</p>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${isFlexible ? 'bg-teal-100 text-teal-800' : 'bg-slate-100 text-slate-700'}`}>
              {isFlexible ? 'Flexible shift' : 'Fixed shift'}
            </span>
            {row?.status && <StatusBadge status={row.status} />}
          </div>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">Good day, {name}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {isFlexible
              ? 'Check in when you start, track breaks, and check out when your session is complete.'
              : 'Your attendance follows your scheduled shift.'}
          </p>
        </div>

        {!isFlexible ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              onClick={onCheckIn}
              disabled={!accountLinked || actionsUnavailable || !canCheckIn}
              className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {checkInLoading
                ? 'Checking In…'
                : hasCheckedIn
                  ? 'Already Checked In'
                  : 'Mark Check In'}
            </button>
            {breakAction}
            <button
              onClick={onCheckOut}
              disabled={!accountLinked || actionsUnavailable || props.capabilities?.canCheckOut === false || !hasCheckedIn || hasCheckedOut}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {checkOutLoading ? 'Checking Out…' : hasCheckedOut ? 'Already Checked Out' : 'Mark Check Out'}
            </button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              onClick={onCheckIn}
              disabled={!accountLinked || actionsUnavailable || !canCheckIn}
              className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {checkInLoading
                ? 'Checking In…'
                : hasCheckedIn && !hasCheckedOut
                  ? 'Checked In'
                  : 'Check In'}
            </button>
            {breakAction}
            <button
              onClick={onCheckOut}
              disabled={!accountLinked || actionsUnavailable || props.capabilities?.canCheckOut === false || !hasActiveSession}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {checkOutLoading ? 'Checking Out…' : 'Check Out'}
            </button>
          </div>
        )}
        <div className="mt-3">
          <ShootAttendanceButton
            shootDuration={row?.shootDuration}
            hasOfficeAttendance={hasCheckedIn}
            disabled={!accountLinked || actionsUnavailable || hasCheckedOut}
            onSaved={props.onShootSaved}
            onError={props.onShootError}
          />
        </div>
      </div>

      {helperError && <button onClick={props.onRefresh} className="mt-3 rounded-lg border px-3 py-2">Refresh attendance</button>}
      <p className="mt-3 text-xs text-slate-500">Session controls show whether you are working now. Daily credited hours and task time are shown separately below. Times use your device timezone; attendance dates follow the organization calendar.</p>
      {needsReview && (
        <p role="alert" className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {props.activeAttendance?.message}
          {props.reviewHref && <Link href={props.reviewHref} className="ml-2 underline">Review earlier attendance</Link>}
          {props.activeAttendance?.startedAt && <> Started {new Date(props.activeAttendance.startedAt).toLocaleString()}.</>}
        </p>
      )}

      {!accountLinked ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your login is not linked to an employee profile yet. An admin needs to assign this user to an employee before you can mark attendance.
        </div>
      ) : (
        <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium text-slate-400">Today</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">{new Date(`${(props.calendarDate ?? row?.date ?? todayString()).slice(0, 10)}T12:00:00Z`).toLocaleDateString([], { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' })}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">{activeSession ? 'Session started' : 'Check-in'}</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              {activeSession
                ? new Date(activeSession.startedAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })
                : formatTime(checkInTime)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">Check-out</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">{formatTime(checkOutTime)}</p>
          </div>
        </div>
      )}

      {breaks.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">{activeSession ? 'Session breaks' : 'Today’s breaks'}</p>
          <ul className="mt-2 space-y-1 text-sm text-amber-900">
            {breaks.map((interval) => {
              const start = new Date(interval.startedAt);
              const end = interval.endedAt ? new Date(interval.endedAt) : null;
              const durationHours = end ? Math.max(0, end.getTime() - start.getTime()) / 3600000 : null;
              return (
                <li key={interval.startedAt}>
                  {formatAttendanceTime(interval.startedAt, row?.employee.organization?.timezone)}
                  {' - '}
                  {end ? formatAttendanceTime(interval.endedAt!, row?.employee.organization?.timezone) : 'In progress'}
                  {durationHours !== null && <> · {formatHoursDuration(durationHours)}</>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {accountLinked && helperError && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {helperError}
        </div>
      )}

      {employeeId && (
        <div className="mt-4 flex justify-start">
          <Link href={`/dashboard/attendance/employee/${employeeId}`} className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            View Monthly Attendance
          </Link>
        </div>
      )}
    </section>
  );
}

function EditAttendanceModal(props: {
  record: AttendanceRecord | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRecover: () => void;
  onSubmit: (payload: {
    date: string;
    checkIn: string;
    checkOut: string;
    sessionId?: number;
    expectedSessionUpdatedAt?: string;
    reopenAsWorking: boolean;
    reopenReason?: string;
    status: AttendanceStatus;
    shootDuration?: 'FULL_DAY' | 'HALF_DAY' | null;
    breaks?: { startedAt: string; endedAt: string | null }[];
  }) => void;
}) {
  const { record, loading, error, onClose, onSubmit } = props;
  const timeZone = record?.employee.organization?.timezone ?? 'UTC';
  const [sessions, setSessions] = useState<AttendanceSessionRecord[]>([]);
  const [selectedSession, setSelectedSession] = useState<AttendanceSessionRecord | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [date, setDate] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [reopenAsWorking, setReopenAsWorking] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [status, setStatus] = useState<AttendanceStatus>('PRESENT');
  const [shootDuration, setShootDuration] = useState<'FULL_DAY' | 'HALF_DAY' | null>(null);
  const [breaks, setBreaks] = useState<{ startedAt: string; endedAt: string }[]>([]);
  const [editingBreaks, setEditingBreaks] = useState(false);
  const [breaksChanged, setBreaksChanged] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!record) return;

    const timeout = window.setTimeout(() => {
      setDate(formatDateInput(record.date));
      setCheckIn(dateTimeInZone(record.checkIn, timeZone));
      setCheckOut(dateTimeInZone(record.checkOut, timeZone));
      setReopenAsWorking(false);
      setReopenReason('');
      setStatus(record.status);
      setShootDuration(record.shootDuration ?? null);
      setBreaks((record.breaks ?? []).map((interval) => ({
        startedAt: dateTimeInZone(interval.startedAt, timeZone),
        endedAt: interval.endedAt ? dateTimeInZone(interval.endedAt, timeZone) : '',
      })));
      setEditingBreaks(false);
      setBreaksChanged(false);
      setFormError(null);
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [record, timeZone]);

  useEffect(() => {
    setSessions([]); setSelectedSession(null); setSessionsError(null); setSessionsLoading(false);
    if (!record || record.shiftDetails?.type !== 'FLEXIBLE' || !record.id) return;
    let cancelled = false;
    setSessionsLoading(true);
    getAttendanceSessions(record.employeeId, record.date).then(value => { if (!cancelled) setSessions(value); })
      .catch(reason => { if (!cancelled) setSessionsError(reason instanceof Error ? reason.message : 'Unable to load sessions'); })
      .finally(() => { if (!cancelled) setSessionsLoading(false); });
    return () => { cancelled = true; };
  }, [record]);
  function selectSession(value: string) {
    const source = sessions.find(item => item.id === Number(value)) ?? null;
    setSelectedSession(source); setFormError(null);
    if (source) {
      setCheckIn(dateTimeInZone(source.startedAt, timeZone)); setCheckOut(dateTimeInZone(source.endedAt, timeZone));
      setBreaks(source.breaks.map(interval => ({ startedAt: dateTimeInZone(interval.startedAt, timeZone), endedAt: dateTimeInZone(interval.endedAt, timeZone) })));
      setBreaksChanged(false);
    }
  }
  if (!record) return null;
  const canEditBreaks = Boolean(checkIn && date === formatDateInput(record.date));

  function submitChanges() {
    try {
      // Clearing an existing checkout is a reopen operation, even if the
      // timestamp control was cleared directly instead of using the checkbox.
      // Never send that state through the ordinary PATCH endpoint.
      const clearingCheckout = Boolean(record!.checkOut) && !checkOut;
      const shouldReopen = reopenAsWorking || clearingCheckout;
      const start = changedInstant(checkIn, selectedSession?.startedAt ?? record!.checkIn, timeZone) ?? selectedSession?.startedAt ?? record!.checkIn;
      const end = changedInstant(checkOut, selectedSession?.endedAt ?? record!.checkOut, timeZone) ?? selectedSession?.endedAt ?? record!.checkOut;
      if (start && end && end < start && !shouldReopen) throw new Error('Check-out must be after check-in. Include the next date for overnight work.');
    let normalizedBreaks: { startedAt: string; endedAt: string | null }[] | undefined;
    if (canEditBreaks && breaksChanged) {
      normalizedBreaks = [];
      for (const [index, interval] of breaks.entries()) {
        const startedAt = instantFromZone(interval.startedAt, timeZone);
        const endedAt = interval.endedAt ? instantFromZone(interval.endedAt, timeZone) : null;
        if (!startedAt || endedAt === undefined) {
          setFormError(`Enter valid start and end times for break ${index + 1}.`);
          return;
        }
        if (!endedAt && checkOut && !shouldReopen) {
          setFormError('Add an end time for every break before checking out.');
          return;
        }
        normalizedBreaks.push({ startedAt, endedAt });
      }
    }
    setFormError(null);
    onSubmit({
      date,
      sessionId: selectedSession?.id,
      expectedSessionUpdatedAt: selectedSession?.updatedAt,
      checkIn: changedInstant(checkIn, selectedSession?.startedAt ?? record!.checkIn, timeZone) ?? '',
      checkOut: shouldReopen ? '' : changedInstant(checkOut, selectedSession?.endedAt ?? record!.checkOut, timeZone) ?? '',
      reopenAsWorking: shouldReopen,
      reopenReason: reopenReason.trim() || undefined,
      status,
      shootDuration,
      breaks: shouldReopen ? undefined : normalizedBreaks,
    });
    } catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Check the entered dates and times.'); }
  }

  return (
    <AttendanceDialog label="Edit attendance" onClose={onClose} busy={loading}>
      <div className="flex w-full flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Edit Attendance</h2>
            <p className="text-xs text-slate-500 mt-1">Dates and times use {timeZone}. Include the checkout date for overnight work.</p>
          </div>
          <button aria-label="Close attendance editor" disabled={loading} onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto px-5 py-5 md:grid-cols-2">
          <div className="md:col-span-2 rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-sm font-medium text-slate-900">{record.employee.name}</p>
            <p className="text-xs text-slate-500 mt-1">{record.employee.designation ?? record.employee.department ?? 'Employee'}</p>
          </div>

          {record.shiftDetails?.type === 'FLEXIBLE' && <div className="md:col-span-2">
            <label htmlFor="attendance-session" className="block text-sm font-medium">Source session for time corrections</label>
            <select id="attendance-session" value={selectedSession?.id ?? ''} onChange={event => selectSession(event.target.value)} className="w-full rounded-lg border p-2">
              <option value="">Daily record (select a session for multi-day or multiple-session corrections)</option>
              {sessions.map(source => <option key={source.id} value={source.id}>{dateTimeInZone(source.startedAt, timeZone)} to {source.endedAt ? dateTimeInZone(source.endedAt, timeZone) : 'Still open'}</option>)}
            </select>
            {sessionsError && <p role="alert">{sessionsError}</p>}
            {record.id && record.checkIn && !record.checkOut && sessions.length === 0 && !sessionsLoading && !sessionsError && <button disabled={loading} onClick={props.onRecover} className="mt-2 rounded-lg border px-3 py-2">Recover unambiguous legacy session</button>}
            <p className="mt-1 text-xs text-slate-500">Recovery preserves the original check-in. The employee can then resume or check out. Overlapping histories require review.</p>
          </div>}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2" htmlFor="attendance-date">Date</label>
            <input type="date" id="attendance-date" value={date} disabled={reopenAsWorking || Boolean(selectedSession)} onChange={(event) => setDate(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-100 disabled:text-slate-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2" htmlFor="attendance-status">Status</label>
            <select id="attendance-status" value={shootDuration ? `SHOOT_${shootDuration}` : status} disabled={loading} onChange={(event) => {
              const value = event.target.value;
              if (value === 'SHOOT_FULL_DAY') { setStatus('PRESENT'); setShootDuration('FULL_DAY'); }
              else if (value === 'SHOOT_HALF_DAY') { setStatus('HALF_DAY'); setShootDuration('HALF_DAY'); }
              else { setStatus(value as AttendanceStatus); setShootDuration(null); }
            }} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-100 disabled:text-slate-500">
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="HALF_DAY">Half Day</option>
              <option value="SHOOT_FULL_DAY">Full-day Shoot</option>
              <option value="SHOOT_HALF_DAY">Half-day Shoot</option>
              <option value="LEAVE">Leave</option>
              <option value="HOLIDAY">Corporate Holiday</option>
              <option value="WEEKLY_OFF">Weekly Holiday</option>
              <option value="UPCOMING">Upcoming</option>
              <option value="NOT_STARTED">Not Started</option>
              <option value="NOT_SCHEDULED">Not Scheduled</option>
            </select>
          </div>
          <div>
            <AttendanceDateTimeInput id="attendance-checkIn" label="Check In" value={checkIn} disabled={reopenAsWorking} onChange={setCheckIn} />
          </div>
          <div>
            <AttendanceDateTimeInput id="attendance-checkOut" label="Check Out" value={checkOut} disabled={reopenAsWorking} onChange={setCheckOut} />
          </div>

          {record.checkOut && (
            <section className="md:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <label className="flex items-start gap-3 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={reopenAsWorking}
                  onChange={(event) => setReopenAsWorking(event.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                />
                <span>Clear the mistaken checkout and let the employee continue working</span>
              </label>
              {reopenAsWorking && (
                <>
                  <p className="mt-2 text-xs text-slate-600">
                    This clears the checkout and leaves attendance open. The employee can start a new task timer when ready and check out from their account when finished. Any timer stopped at the original checkout remains stopped.
                  </p>
                  <label className="mt-3 block text-xs font-medium text-slate-600">
                    Correction reason (optional)
                    <input
                      type="text"
                      maxLength={500}
                      value={reopenReason}
                      onChange={(event) => setReopenReason(event.target.value)}
                      placeholder="Checkout was recorded by mistake"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                    />
                  </label>
                </>
              )}
            </section>
          )}

          {canEditBreaks && !reopenAsWorking && (
            <section className="md:col-span-2" aria-label="Attendance breaks">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-800">Breaks</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {breaks.length === 0 ? 'None recorded' : `${breaks.length} ${breaks.length === 1 ? 'break' : 'breaks'} recorded`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingBreaks((current) => !current)}
                  aria-expanded={editingBreaks}
                  className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium text-orange-700 hover:bg-orange-50"
                >
                  {editingBreaks ? 'Done' : 'Edit breaks'}
                </button>
              </div>
              {editingBreaks && (
                <div className="mt-3 space-y-2">
                  {breaks.map((interval, index) => (
                    <div key={index} className="grid min-w-0 grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] sm:items-end">
                      <AttendanceDateTimeInput id={`break-${index}-start`} label={`Break ${index + 1} start`} value={interval.startedAt} onChange={(value) => { setBreaksChanged(true); setBreaks((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, startedAt: value } : item)); }} />
                      <AttendanceDateTimeInput id={`break-${index}-end`} label={`Break ${index + 1} end`} value={interval.endedAt} onChange={(value) => { setBreaksChanged(true); setBreaks((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, endedAt: value } : item)); }} />
                      <button
                        type="button"
                        onClick={() => { setBreaksChanged(true); setBreaks((current) => current.filter((_, itemIndex) => itemIndex !== index)); }}
                        aria-label={`Remove break ${index + 1}`}
                        title={`Remove break ${index + 1}`}
                        className="inline-flex h-8 w-8 items-center justify-center justify-self-end rounded-lg text-slate-500 hover:bg-white hover:text-rose-600 sm:justify-self-center"
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => { setBreaksChanged(true); setBreaks((current) => [...current, { startedAt: '', endedAt: '' }]); }}
                    disabled={breaks.length >= 20}
                    className="rounded-lg px-2 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    + Add break
                  </button>
                </div>
              )}
            </section>
          )}

          {(formError || error) && <p className="md:col-span-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{formError ?? error}</p>}
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4">
          <button aria-label="Close attendance editor" disabled={loading} onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50">Cancel</button>
          <button onClick={submitChanges} disabled={loading} className="px-4 py-2 rounded-lg bg-orange-500 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-50">
            {loading ? (reopenAsWorking ? 'Reopening…' : 'Saving…') : reopenAsWorking ? 'Reopen Attendance' : 'Save Changes'}
          </button>
        </div>
      </div>
    </AttendanceDialog>
  );
}

export default function AttendancePage() {
  const { loading, authenticated } = useAuth();
  const scope = useAuthSession();
  if (loading) return <p className="p-6 text-sm text-slate-600">Loading attendance...</p>;
  if (!authenticated) return <p className="p-6 text-sm text-slate-600">Please sign in to view attendance.</p>;
  return <AttendancePageContent key={`${scope.user?.id}:${scope.organizationId}:${scope.activeBusinessUnitId}`} />;
}
function AttendancePageContent() {
  const searchParams = useSearchParams();
  const authSession = useAuthSession();
  const personalAttendanceEnabled = canLoadPersonalAttendance(authSession);
  const session = {
    role: (authSession.role as 'SUPER_ADMIN' | 'ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE') ?? 'EMPLOYEE',
    employeeId: authSession.employeeId ?? null,
    name: authSession.user?.name ?? 'User',
  };
  const canManageShifts = session.role === 'SUPER_ADMIN' || session.role === 'ADMIN' || session.role === 'HR';
  const initialPage = Number(searchParams.get('page')) || 1;
  const initialLimit = Number(searchParams.get('limit')) || 10;
  const [page, setPage] = useState(initialPage);
  const [limit] = useState(initialLimit);
  const [historyRange, setHistoryRange] = useState<'30' | 'all'>('30');
  const [historyData, setHistoryData] = useState<Awaited<ReturnType<typeof getMyAttendanceHistory>> | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [employeeId, setEmployeeId] = useState(searchParams.get('employeeId') || '');
  const [department, setDepartment] = useState(searchParams.get('department') || '');
  const [date, setDate] = useState(searchParams.get('date') || todayString());
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [historyStatus, setHistoryStatus] = useState(searchParams.get('status') || '');
  const [attendanceCardFilter, setAttendanceCardFilter] = useState<
    'WORKING' | 'NOT_CHECKED_IN' | 'LATE' | 'FOLLOW_UP' | undefined
  >();
  const [overviewOrganizationId, setOverviewOrganizationId] = useState('');
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
  const attendanceEditInFlight = useRef(false);
  const [createAttendanceLoading, setCreateAttendanceLoading] = useState(false);
  const [createAttendanceError, setCreateAttendanceError] = useState<string | null>(null);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);
  const [holidays, setHolidays] = useState<HolidayRecord[]>([]);
  const [holidayStartDate, setHolidayStartDate] = useState('');
  const [holidayEndDate, setHolidayEndDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayFamilyWide, setHolidayFamilyWide] = useState(false);
  const [editingHolidayId, setEditingHolidayId] = useState<number | null>(null);
  const [showHolidayForm, setShowHolidayForm] = useState(false);
  const [holidaySaving, setHolidaySaving] = useState(false);
  const [holidayError, setHolidayError] = useState<string | null>(null);
  const [holidaySuccess, setHolidaySuccess] = useState<string | null>(null);
  const [editingShift, setEditingShift] = useState<ShiftRecord | null>(null);
  const [showCreateShift, setShowCreateShift] = useState(false);
  const [newShift, setNewShift] = useState({
    name: '',
    type: 'FIXED' as 'FIXED' | 'FLEXIBLE',
    startTime: '09:00',
    endTime: '18:00',
    requiredHours: '8',
    minPresentHours: '5',
    gracePeriodMinutes: '15',
    workingDays: [1, 2, 3, 4, 5],
  });
  const [assignEmployeeId, setAssignEmployeeId] = useState('');
  const [assignShiftId, setAssignShiftId] = useState('');
  const [shiftError, setShiftError] = useState<string | null>(null);
  const shiftInFlight = useRef(false);
  const [shiftBusy, setShiftBusy] = useState(false);
  const [shiftSuccess, setShiftSuccess] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const canViewAdminAttendance = session.role === 'SUPER_ADMIN' || session.role === 'ADMIN' || session.role === 'HR';
  const { employees, error: employeesError, refetch: refetchEmployees } = useEmployees(canViewAdminAttendance);
  const [jobStatus, setJobStatus] = useState<AttendanceJobStatus[] | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  useEffect(() => {
    if (!canViewAdminAttendance) return;
    let cancelled = false;
    getAttendanceJobStatus().then(value => { if (!cancelled) setJobStatus(value); }).catch(() => { if (!cancelled) setJobError('Reconciliation status unavailable.'); });
    return () => { cancelled = true; };
  }, [canViewAdminAttendance]);
  const { data, loading, error, refetch } = useAttendance(
    {
      page,
      limit,
      employeeId: canViewAdminAttendance && employeeId ? Number(employeeId) : undefined,
      department: canViewAdminAttendance && department ? department : undefined,
      date,
      status: status ? (status as AttendanceStatus) : undefined,
      organizationId:
        session.role === 'SUPER_ADMIN' && overviewOrganizationId
          ? Number(overviewOrganizationId)
          : undefined,
      attentionFilter: attendanceCardFilter,
    },
    canViewAdminAttendance ? 'all' : 'me',
  );
  const today = useTodayAttendance();
  const mySnapshot = useMyAttendanceSnapshot();
  const calendarInitialized = useRef(false);
  const reportSelectionTouched = useRef(false);
  useEffect(() => {
    if (today.data?.date && !calendarInitialized.current) {
      if (!searchParams.get('date')) setDate(today.data.date.slice(0, 10));
      if (!reportSelectionTouched.current) { setReportMonth(today.data.date.slice(5, 7)); setReportYear(today.data.date.slice(0, 4)); }
      calendarInitialized.current = true;
    }
  }, [today.data?.date, searchParams]);
  const todayRows = useMemo(() => today.data?.rows ?? [], [today.data?.rows]);
  const overviewUnavailable = today.loading || Boolean(today.error);
  const overviewOrganizations = useMemo(() => {
    const organizations = new Map<number, string>();
    for (const row of todayRows) {
      const organization = row.employee.organization;
      if (organization) organizations.set(organization.id, organization.name);
    }
    return [...organizations.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [todayRows]);
  const overviewRows = useMemo(
    () =>
      overviewOrganizationId
        ? todayRows.filter(
            (row) =>
              row.employee.organization?.id === Number(overviewOrganizationId),
          )
        : todayRows,
    [overviewOrganizationId, todayRows],
  );
  const overviewMetrics = useMemo(() => {
    const scheduledRows = overviewRows.filter((row) =>
      ['PRESENT', 'ABSENT', 'HALF_DAY'].includes(row.status),
    );
    const presentRows = scheduledRows.filter((row) =>
      ['PRESENT', 'HALF_DAY'].includes(row.status),
    );
    const followUpRows = overviewRows.filter(
      (row) => row.status === 'ABSENT' || row.lateMinutes > 0,
    );
    const organizations = new Map<
      number,
      { id: number; name: string; scheduled: number; present: number; absent: number; late: number; followUp: number }
    >();
    for (const row of overviewRows) {
      const organization = row.employee.organization;
      if (!organization) continue;
      const metrics = organizations.get(organization.id) ?? {
        id: organization.id,
        name: organization.name,
        scheduled: 0,
        present: 0,
        absent: 0,
        late: 0,
        followUp: 0,
      };
      if (['PRESENT', 'ABSENT', 'HALF_DAY'].includes(row.status)) {
        metrics.scheduled += 1;
      }
      if (['PRESENT', 'HALF_DAY'].includes(row.status)) metrics.present += 1;
      if (row.status === 'ABSENT') metrics.absent += 1;
      if (row.lateMinutes > 0) metrics.late += 1;
      if (row.status === 'ABSENT' || row.lateMinutes > 0) {
        metrics.followUp += 1;
      }
      organizations.set(organization.id, metrics);
    }
    const organizationRows = [...organizations.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
    return {
      checkedIn: overviewRows.filter((row) => row.checkIn && !row.checkOut).length,
      notCheckedIn: overviewRows.filter((row) => row.status === 'ABSENT').length,
      late: overviewRows.filter((row) => row.lateMinutes > 0).length,
      followUp: followUpRows.length,
      scheduled: scheduledRows.length,
      present: presentRows.length,
      coverage:
        scheduledRows.length > 0
          ? Math.round((presentRows.length / scheduledRows.length) * 100)
          : null,
      organizations: organizationRows,
      organizationsWithFollowUp: organizationRows.filter(
        (organization) => organization.followUp > 0,
      ).length,
      workHours: {
        overtime: overviewRows.reduce((total, row) => total + row.overtimeHours, 0),
        shortfall: overviewRows.reduce(
          (total, row) => total + (row.shortfallHours ?? 0),
          0,
        ),
        worked: overviewRows.reduce(
          (total, row) => total + (row.workingHours ?? 0),
          0,
        ),
        task: overviewRows.reduce((total, row) => total + (row.taskHours ?? 0), 0),
      },
    };
  }, [overviewRows]);
  const checkInMutation = useCheckIn();
  const checkOutMutation = useCheckOut();
  const updateAttendanceMutation = useUpdateAttendance();
  const [breakActionLoading, setBreakActionLoading] = useState(false);
  const attendanceActionInFlight = useRef(false);
  const [attendanceActionBusy, setAttendanceActionBusy] = useState(false);
  const [breakActionError, setBreakActionError] = useState<string | null>(null);
  const [workBalances, setWorkBalances] = useState<WorkHourBalances | null>(null);
  const [teamWeeklyHours, setTeamWeeklyHours] = useState<TeamWeeklyWorkHours | null>(null);
  const [teamWeekOffset, setTeamWeekOffset] = useState(0);
  const [teamWeeklyHoursLoading, setTeamWeeklyHoursLoading] = useState(false);
  const selectedTeamWeek = useMemo(() => weekRangeForOffset(teamWeekOffset), [teamWeekOffset]);

  useEffect(() => {
    if (canViewAdminAttendance) return;
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    getMyAttendanceHistory({
      page,
      limit: 10,
      all: historyRange === 'all',
      status: historyStatus ? historyStatus as AttendanceStatus : undefined,
    })
      .then((result) => {
        if (!cancelled) setHistoryData(result);
      })
      .catch((reason) => {
        if (!cancelled) {
          setHistoryError(reason instanceof Error ? reason.message : 'Unable to load attendance history.');
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canViewAdminAttendance, historyRange, historyRefreshKey, historyStatus, page]);

  useEffect(() => {
    async function loadShifts() {
      try {
        setShifts(await getShifts());
      } catch (error) {
        reportError(error, 'Unable to load shifts');
        setShifts([]);
      }
    }

    async function loadHolidays() {
      try {
        setHolidays(await getHolidays());
      } catch (error) {
        reportError(error, 'Unable to load corporate holidays');
        setHolidays([]);
      }
    }

    loadShifts();
    loadHolidays();
  }, []);

  useEffect(() => {
    if (!personalAttendanceEnabled) return;
    let cancelled = false;
    getWorkHourBalances()
      .then((balances) => { if (!cancelled) setWorkBalances(balances); })
      .catch(() => { if (!cancelled) setWorkBalances(null); });
    return () => { cancelled = true; };
  }, [session.employeeId, authSession.organizationId, personalAttendanceEnabled]);

  useEffect(() => {
    if (!canViewAdminAttendance) return;
    let cancelled = false;
    setTeamWeeklyHoursLoading(true);
    getTeamWeeklyWorkHours(selectedTeamWeek.key)
      .then((result) => { if (!cancelled) setTeamWeeklyHours(result); })
      .catch((error) => {
        reportError(error, 'Unable to load team weekly work hours');
        if (!cancelled) setTeamWeeklyHours(null);
      })
      .finally(() => { if (!cancelled) setTeamWeeklyHoursLoading(false); });
    return () => { cancelled = true; };
  }, [canViewAdminAttendance, selectedTeamWeek.key]);

  const employeeOptions = useMemo(
    () => employees.map((employee) => ({ id: employee.id, name: employee.name, email: employee.email ?? null })),
    [employees],
  );

  const myTodayRow = useMemo(() => {
    return today.data?.rows.find((row) => row.employeeId === session.employeeId) ?? null;
  }, [session.employeeId, today.data]);
  const resolvedEmployeeId = myTodayRow?.employeeId ?? session.employeeId;
  const accountLinked = canLoadPersonalAttendance(authSession) && (Boolean(resolvedEmployeeId) || (!canViewAdminAttendance && today.error !== 'Your login is not linked to an employee profile yet.'));

  async function handleEmployeeAction(mode: 'in' | 'out' | 'break') {
    if (attendanceActionInFlight.current || !mySnapshot.data || mySnapshot.error || mySnapshot.loading) return;
    if (mySnapshot.data.activeAttendance?.kind === 'REVIEW_REQUIRED') return;
    attendanceActionInFlight.current = true;
    setAttendanceActionBusy(true);
    setBreakActionError(null);
    checkInMutation.setError(null);
    checkOutMutation.setError(null);
    try {
      if (mode === 'in') {
        await checkInMutation.mutate({});
      } else if (mode === 'out') {
        await checkOutMutation.mutate({});
      } else {
        setBreakActionLoading(true);
        if (mySnapshot.data?.onBreak ?? myTodayRow?.onBreak) {
          await stopAttendanceBreak();
        } else {
          await startAttendanceBreak();
        }
      }

      await refreshAfterAttendanceChange();
      setHistoryRefreshKey((current) => current + 1);
    } catch (error) {
      if (mode === 'break') setBreakActionError(error instanceof Error ? error.message : 'Unable to update your break. Please refresh attendance.');
      await Promise.all([refetch(), today.refetch(), mySnapshot.refetch()]);
      // Errors are mapped in the hooks and shown in the UI.
    } finally {
      setBreakActionLoading(false);
      attendanceActionInFlight.current = false;
      setAttendanceActionBusy(false);
    }
  }

  async function handleAttendanceUpdate(payload: {
    date: string;
    checkIn: string;
    checkOut: string;
    sessionId?: number;
    expectedSessionUpdatedAt?: string;
    reopenAsWorking: boolean;
    reopenReason?: string;
    status: AttendanceStatus;
    shootDuration?: 'FULL_DAY' | 'HALF_DAY' | null;
    breaks?: { startedAt: string; endedAt: string | null }[];
  }) {
    if (!editingRecord || attendanceEditInFlight.current) return;
    attendanceEditInFlight.current = true; setCreateAttendanceLoading(true);

    try {
      setCreateAttendanceError(null);
      if (payload.reopenAsWorking) {
        if (!editingRecord.id) return;
        const confirmed = window.confirm(
          `Reopen attendance for ${editingRecord.employee.name}? This clears the checkout, leaves attendance open, and requires the employee to start a new task timer and check out when finished.`,
        );
        if (!confirmed) return;
        const reopened = await updateAttendanceMutation.reopen(editingRecord.id, {
          reason: payload.reopenReason,
        });
        if (reopened.checkOut !== null) {
          throw new Error('Attendance reopen completed without clearing checkout. Reload and try again.');
        }
      } else if (payload.sessionId) {
        await correctAttendanceSession(payload.sessionId, {
          checkIn: payload.checkIn || undefined,
          checkOut: payload.checkOut || undefined,
          status: payload.status,
          shootDuration: payload.shootDuration,
          breaks: payload.breaks,
          expectedSessionUpdatedAt: payload.expectedSessionUpdatedAt,
        });
      } else if (editingRecord.id) {
        await updateAttendanceMutation.mutate(editingRecord.id, {
          date: payload.date,
          expectedVersion: editingRecord.version,
          checkIn: payload.checkIn
            ? payload.checkIn
            : undefined,
          checkOut: payload.checkOut
            ? payload.checkOut
            : undefined,
          status: payload.status !== editingRecord.status ? payload.status : undefined,
          shootDuration:
            payload.shootDuration !== (editingRecord.shootDuration ?? null)
              ? payload.shootDuration
              : undefined,
          breaks: payload.breaks,
        });
      } else {
        setCreateAttendanceLoading(true);
        try {
          await createAttendanceForEmployeeDate(editingRecord.employeeId, {
            date: payload.date,
            checkIn: payload.checkIn
              ? payload.checkIn
              : undefined,
            checkOut: payload.checkOut
              ? payload.checkOut
              : undefined,
            status: payload.status,
            shootDuration: payload.shootDuration,
            breaks: payload.breaks,
          });
        } catch (error) {
          setCreateAttendanceError(
            error instanceof Error
              ? error.message
              : 'Unable to create attendance record.',
          );
          throw error;
        } finally {
          setCreateAttendanceLoading(false);
        }
      }
      await refreshAfterAttendanceChange();
      setHistoryRefreshKey((current) => current + 1);
      setReportRefreshKey((current) => current + 1);
      setEditingRecord(null);
    } catch (error) {
      setCreateAttendanceError(error instanceof Error ? error.message : 'Unable to save attendance correction.');
    } finally { attendanceEditInFlight.current = false; setCreateAttendanceLoading(false); }
  }

  async function handleLegacyRecovery() {
    if (!editingRecord?.id || attendanceEditInFlight.current) return;
    if (!window.confirm('Recover the original source session without inventing a checkout time? The employee can resume or check out afterward.')) return;
    attendanceEditInFlight.current = true; setCreateAttendanceLoading(true); setCreateAttendanceError(null);
    try {
      await recoverAttendanceSession(editingRecord.id);
      await Promise.all([refetch(), today.refetch(), mySnapshot.refetch()]);
      setEditingRecord(null);
    } catch (error) { setCreateAttendanceError(error instanceof Error ? error.message : 'Legacy recovery requires review.'); }
    finally { attendanceEditInFlight.current = false; setCreateAttendanceLoading(false); }
  }

  function handleResetFilters() {
    setEmployeeId('');
    setDepartment('');
    setDate(todayString());
    setStatus('');
    setAttendanceCardFilter(undefined);
    setOverviewOrganizationId('');
    setPage(1);
  }

  function applyAttendanceCardFilter(
    filter: 'WORKING' | 'NOT_CHECKED_IN' | 'LATE' | 'FOLLOW_UP',
  ) {
    setDate(todayString());
    setStatus('');
    setEmployeeId('');
    setDepartment('');
    setAttendanceCardFilter((current) =>
      current === filter ? undefined : filter,
    );
    setPage(1);
  }

  function selectOverviewOrganization(value: string) {
    setOverviewOrganizationId(value);
    setAttendanceCardFilter(undefined);
    setStatus('');
    setEmployeeId('');
    setDepartment('');
    setDate(todayString());
    setPage(1);
  }

  const [monthlyReport, setMonthlyReport] = useState<MonthlyAttendanceReportResponse | null>(null);
  const [monthlyReportLoading, setMonthlyReportLoading] = useState(false);
  const [monthlyReportError, setMonthlyReportError] = useState<string | null>(null);
  const [reportMonth, setReportMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [reportYear, setReportYear] = useState(String(new Date().getFullYear()));
  const [reportEmployeeId, setReportEmployeeId] = useState('');
  const [reportDepartment, setReportDepartment] = useState('');
  const [reportStatus, setReportStatus] = useState<MonthlyReportStatus>('');
  const [reportRefreshKey, setReportRefreshKey] = useState(0);
  const reportQueryKey = JSON.stringify([reportYear, reportMonth, reportEmployeeId, reportDepartment, reportStatus, authSession.organizationId, authSession.activeBusinessUnitId, reportRefreshKey]);
  const [reportResultKey, setReportResultKey] = useState('');
  const [reportGeneratedAt, setReportGeneratedAt] = useState('');

  useEffect(() => {
    if (!canViewAdminAttendance) {
      setMonthlyReport(null);
      return;
    }

    let cancelled = false;
    async function loadMonthlyReport() {
      setMonthlyReportLoading(true);
      setMonthlyReportError(null);
      try {
        const response = await getMonthlyAttendanceReport({
          month: reportMonth,
          year: reportYear,
          employeeId: reportEmployeeId ? Number(reportEmployeeId) : undefined,
          department: reportDepartment || undefined,
          status: reportStatus || undefined,
        });
        if (!cancelled) {
          setMonthlyReport(response);
          setReportResultKey(reportQueryKey);
          setReportGeneratedAt(new Date().toISOString());
        }
      } catch (err) {
        if (!cancelled) {
          setMonthlyReportError(err instanceof Error ? err.message : 'Unable to load monthly attendance report.');
          setMonthlyReport(null);
        }
      } finally {
        if (!cancelled) {
          setMonthlyReportLoading(false);
        }
      }
    }

    void loadMonthlyReport();
    return () => {
      cancelled = true;
    };
  }, [canViewAdminAttendance, reportDepartment, reportEmployeeId, reportMonth, reportRefreshKey, reportStatus, reportYear, reportQueryKey]);

  function exportMonthlyReport() {
    const rows = monthlyReport?.rows ?? [];
    if (rows.length === 0 || monthlyReportLoading || monthlyReportError || reportResultKey !== reportQueryKey) return;

    const headers = ['Employee Name', 'Organization', 'Employee ID', 'Department', 'Role', 'Total Present', 'Total Absent', 'Late Count', 'Half Days', 'Leaves', 'Holidays', 'Working Days', 'Attendance %', 'Overtime (hrs)', 'Worked (hrs)', 'Expected (hrs)', 'Shortfall (hrs)', 'Generated at (UTC)', 'Applied month', 'Applied department', 'Selected organization'];
    const body = rows.map((row) => [
      row.employeeName,
      row.organization?.name ?? '',
      row.employeeId,
      row.department ?? '',
      row.role,
      row.presentCount,
      row.absentCount,
      row.lateCount,
      row.halfDayCount,
      row.leaveCount,
      row.holidayCount,
      row.workingDays,
      `${row.attendancePercent}%`,
      row.overtimeHours?.toFixed(2) ?? '0.00',
      row.totalWorkedHours?.toFixed(2) ?? '0.00',
      row.totalExpectedHours?.toFixed(2) ?? '0.00',
      row.shortfallHours?.toFixed(2) ?? '0.00',
      reportGeneratedAt, `${reportYear}-${reportMonth}`, reportDepartment || 'All', authSession.organizationId ?? 'All',
    ].map(csvCell).join(','));

    const csv = [headers.join(','), ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-${monthlyReport?.month ?? 'report'}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const attendanceResponse = canViewAdminAttendance ? data : historyData;
  const attendanceRows = attendanceResponse?.data ?? [];
  const tableLoading = canViewAdminAttendance ? loading : historyLoading;
  const tableError = canViewAdminAttendance ? error : historyError;
  const totalPages = Math.max(
    1,
    Math.ceil((attendanceResponse?.total ?? 0) / (attendanceResponse?.limit ?? limit)),
  );
  const showEmptyState = !tableLoading && (attendanceRows.length === 0 || Boolean(tableError));

  async function refreshAfterAttendanceChange(refreshShiftDirectory = false) {
    const refreshed = await refreshAttendanceViews({
      shared: [refetch, ...(refreshShiftDirectory
        ? [refetchEmployees, async () => setShifts(await getShifts())]
        : [])],
      personalEnabled: personalAttendanceEnabled,
      personal: [today.refetch, mySnapshot.refetch, async () => setWorkBalances(await getWorkHourBalances())],
    });
    setRefreshWarning(refreshed ? null : 'Changes were saved, but some attendance data could not be refreshed. Reload the page before making another change.');
  }

  async function handleCreateShift() {
    if (shiftInFlight.current) return;
    shiftInFlight.current = true; setShiftBusy(true);
    try {
      setShiftError(null);
      setShiftSuccess(null);
      setRefreshWarning(null);
      await createShift({
        name: newShift.name,
        type: newShift.type,
        startTime: newShift.startTime || undefined,
        endTime: newShift.endTime || undefined,
        requiredHours: shiftNumber(newShift.requiredHours, 8, 0.01, 24),
        minPresentHours: shiftNumber(newShift.minPresentHours, 5, 0, 24),
        gracePeriodMinutes: shiftNumber(newShift.gracePeriodMinutes, 15, 0, 1440),
        workingDays: newShift.workingDays,
      });
      await refreshAfterAttendanceChange(true);
      setReportRefreshKey(current => current + 1);
      setHistoryRefreshKey(current => current + 1);
      setShiftSuccess('Shift created successfully.');
      setNewShift((prev) => ({ ...prev, name: '' }));
      setShowCreateShift(false);
    } catch (err) {
      setShiftError(err instanceof Error ? err.message : 'Unable to create shift.');
    } finally { shiftInFlight.current = false; setShiftBusy(false); }
  }

  async function handleAssignShift() {
    if (shiftInFlight.current) return;
    shiftInFlight.current = true; setShiftBusy(true);
    try {
      setShiftError(null);
      setShiftSuccess(null);
      setRefreshWarning(null);
      await assignShift(Number(assignEmployeeId), Number(assignShiftId));
      await refreshAfterAttendanceChange(true);
      setReportRefreshKey(current => current + 1);
      setHistoryRefreshKey(current => current + 1);
      setShiftSuccess('Shift assigned successfully.');
    } catch (err) {
      setShiftError(err instanceof Error ? err.message : 'Unable to assign shift.');
    } finally { shiftInFlight.current = false; setShiftBusy(false); }
  }

  async function handleUpdateShift() {
    if (!editingShift) return;

    if (shiftInFlight.current) return;
    shiftInFlight.current = true; setShiftBusy(true);
    try {
      setShiftError(null);
      setShiftSuccess(null);
      setRefreshWarning(null);
      await updateShift(editingShift.id, {
        name: editingShift.name,
        ...(editingShift.type !== 'ROTATIONAL'
          ? { type: editingShift.type }
          : {}),
        startTime: editingShift.startTime,
        endTime: editingShift.endTime,
        requiredHours: editingShift.requiredHours,
        minPresentHours: editingShift.minPresentHours,
        gracePeriodMinutes: editingShift.gracePeriodMinutes,
        workingDays: workingDaysForShift(editingShift),
      });
      await refreshAfterAttendanceChange(true);
      setReportRefreshKey(current => current + 1);
      setHistoryRefreshKey(current => current + 1);
      setShiftSuccess('Shift updated successfully.');
      setEditingShift(null);
    } catch (err) {
      setShiftError(err instanceof Error ? err.message : 'Unable to update shift.');
    } finally { shiftInFlight.current = false; setShiftBusy(false); }
  }

  async function handleDeleteShift(shiftId: number) {
    const shift = shifts.find((item) => item.id === shiftId);
    if (!shift) return;

    const confirmed = window.confirm(`Delete the "${shift.name}" shift? This action cannot be undone.`);
    if (!confirmed) return;

    if (shiftInFlight.current) return;
    shiftInFlight.current = true; setShiftBusy(true);
    try {
      setShiftError(null);
      setShiftSuccess(null);
      setRefreshWarning(null);
      await deleteShift(shiftId);
      await refreshAfterAttendanceChange(true);
      setReportRefreshKey(current => current + 1);
      setHistoryRefreshKey(current => current + 1);
      setShiftSuccess('Shift deleted successfully.');
    } catch (err) {
      setShiftError(err instanceof Error ? err.message : 'Unable to delete shift.');
    } finally { shiftInFlight.current = false; setShiftBusy(false); }
  }

  function resetHolidayForm() {
    setHolidayStartDate('');
    setHolidayEndDate('');
    setHolidayName('');
    setHolidayFamilyWide(false);
    setEditingHolidayId(null);
    setShowHolidayForm(false);
  }

  async function handleSaveHoliday() {
    if (!holidayStartDate || !holidayEndDate || !holidayName.trim()) return;
    setHolidaySaving(true);
    try {
      setHolidayError(null);
      setHolidaySuccess(null);
      if (editingHolidayId != null) {
        await updateHoliday(editingHolidayId, {
          startDate: holidayStartDate,
          endDate: holidayEndDate,
          name: holidayName.trim(),
          familyWide: holidayFamilyWide,
        });
        setHolidaySuccess('Holiday updated successfully.');
      } else {
        await createHoliday({
          startDate: holidayStartDate,
          endDate: holidayEndDate,
          name: holidayName.trim(),
          familyWide: holidayFamilyWide,
        });
        setHolidaySuccess('Holiday added successfully.');
      }
      setHolidays(await getHolidays());
      resetHolidayForm();
      await Promise.all([refetch(), today.refetch()]);
      setReportRefreshKey((current) => current + 1);
    } catch (error) {
      setHolidayError(error instanceof Error ? error.message : 'Unable to save holiday.');
    } finally {
      setHolidaySaving(false);
    }
  }

  function handleEditHoliday(holiday: HolidayRecord) {
    setEditingHolidayId(holiday.id);
    setHolidayStartDate(holiday.startDate.slice(0, 10));
    setHolidayEndDate(holiday.endDate.slice(0, 10));
    setHolidayName(holiday.name);
    setHolidayFamilyWide(holiday.familyRootOrganizationId != null);
    setShowHolidayForm(true);
    setHolidayError(null);
    setHolidaySuccess(null);
  }

  function handleStartAddHoliday() {
    resetHolidayForm();
    setShowHolidayForm(true);
    setHolidayFamilyWide(false);
    setHolidayError(null);
    setHolidaySuccess(null);
  }

  async function handleDeleteHoliday(holiday: HolidayRecord) {
    if (!window.confirm(`Delete the "${holiday.name}" holiday?`)) return;
    try {
      setHolidayError(null);
      setHolidaySuccess(null);
      await deleteHoliday(holiday.id);
      setHolidays(await getHolidays());
      if (editingHolidayId === holiday.id) resetHolidayForm();
      setHolidaySuccess('Holiday deleted successfully.');
      await Promise.all([refetch(), today.refetch()]);
      setReportRefreshKey((current) => current + 1);
    } catch (error) {
      setHolidayError(error instanceof Error ? error.message : 'Unable to delete holiday.');
    }
  }

  return (
    <div className="p-6 space-y-6">
      {refreshWarning && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{refreshWarning}</p>}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{canViewAdminAttendance ? 'Employee Attendance' : 'My Attendance'}</h1>
          <p className="text-sm text-slate-500 mt-1">
            {canViewAdminAttendance
              ? 'Review daily attendance and team work hours.'
              : 'A clear view of your day, task time, and attendance history.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canViewAdminAttendance && <TableActions moduleKey="attendance" rows={attendanceRows} onRefresh={refetch} />}
          {canViewAdminAttendance ? (
            <button onClick={exportMonthlyReport} disabled={!monthlyReport?.rows.length || monthlyReportLoading || Boolean(monthlyReportError) || reportResultKey !== reportQueryKey} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
              Export CSV
            </button>
          ) : null}
        </div>
      </div>

      {canViewAdminAttendance && <section aria-label="Attendance reconciliation health" className="my-3 rounded-xl border bg-white p-3 text-sm text-slate-600">
        {jobError ?? (jobStatus === null ? 'Loading reconciliation status...' : jobStatus.length === 0 ? 'No completed scheduled reconciliation is recorded yet.' :
          `Recent reconciliation: ${jobStatus.filter(job => job.completedAt).length} completed, ${jobStatus.filter(job => !job.completedAt).length} pending, ${jobStatus.filter(job => job.lastError).length} need retry.`)}
        {jobStatus?.find(job => job.completedAt)?.completedAt && <span className="ml-2">Last completion: {new Date(jobStatus.find(job => job.completedAt)!.completedAt!).toLocaleString()}</span>}
      </section>}
      {(!canViewAdminAttendance || session.role === 'HR') && (
        <div className="grid items-stretch gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <EmployeeAttendancePanel
            name={session.name}
            employeeId={resolvedEmployeeId}
            accountLinked={accountLinked}
            helperError={
              checkInMutation.error ??
              checkOutMutation.error ??
              breakActionError ??
              (today.error === 'Your login is not linked to an employee profile yet.'
                ? null
                : today.error ?? mySnapshot.error)
            }
            row={mySnapshot.data && resolvedEmployeeId ? {
              ...(myTodayRow ?? { id: null, employeeId: resolvedEmployeeId,
                employee: { id: resolvedEmployeeId, name: session.name, department: null, designation: null },
                date: mySnapshot.data.date, workingHours: mySnapshot.data.workingHours ?? null,
                lateMinutes: mySnapshot.data.lateMinutes, overtimeHours: mySnapshot.data.overtimeHours }),
              checkIn: mySnapshot.data.checkIn,
              checkOut: mySnapshot.data.checkOut,
              onBreak: mySnapshot.data.onBreak,
              breaks: mySnapshot.data.breaks ?? [],
              status: mySnapshot.data.status,
              isShootDay: mySnapshot.data.isShootDay,
              shootDuration: mySnapshot.data.shootDuration,
              shiftDetails: mySnapshot.data.shiftDetails,
            } : myTodayRow}
            activeSession={mySnapshot.data?.activeSession ?? null}
            activeAttendance={mySnapshot.data?.activeAttendance}
            capabilities={mySnapshot.data?.capabilities}
            calendarDate={mySnapshot.data?.date}
            reviewHref={canViewAdminAttendance && mySnapshot.data?.activeAttendance?.startedAt ? `/dashboard/attendance?employeeId=${resolvedEmployeeId}&date=${dateTimeInZone(mySnapshot.data.activeAttendance.startedAt, myTodayRow?.employee.organization?.timezone ?? 'UTC').slice(0, 10)}` : undefined}
            attendanceLoading={mySnapshot.loading || !mySnapshot.data || Boolean(mySnapshot.error) || attendanceActionBusy}
            checkInLoading={checkInMutation.loading}
            checkOutLoading={checkOutMutation.loading}
            breakActionLoading={breakActionLoading}
            onRefresh={() => void mySnapshot.refetch()}
            onCheckIn={() => handleEmployeeAction('in')}
            onCheckOut={() => handleEmployeeAction('out')}
            onBreakAction={() => handleEmployeeAction('break')}
            onShootSaved={async () => {
              await Promise.all([refetch(), today.refetch(), mySnapshot.refetch()]);
            }}
            onShootError={setBreakActionError}
          />
          {accountLinked && <DailyTaskWorkCard enabled={accountLinked} />}
        </div>
      )}

      {accountLinked && (!canViewAdminAttendance || session.role === 'HR') && workBalances && (
        <section className="grid gap-3 xl:grid-cols-2" aria-label="Work hour progress">
          <WorkHourProgress label="This week" balance={workBalances.week} />
          <WorkHourProgress label="Month to date" balance={workBalances.month} />
        </section>
      )}

      {(!canViewAdminAttendance || session.role === 'HR') && (checkInMutation.error || checkOutMutation.error) && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {checkInMutation.error || checkOutMutation.error}
        </div>
      )}

      {canViewAdminAttendance && (
        <>
          <section
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5"
            aria-label="Attendance operations overview"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {session.role === 'SUPER_ADMIN'
                    ? 'Organization attendance overview'
                    : 'Today’s attendance operations'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {session.role === 'SUPER_ADMIN'
                    ? 'Compare attendance coverage across organizations in your authorized scope.'
                    : 'Select a card to see the employees who need attention.'}
                </p>
              </div>
              {session.role === 'SUPER_ADMIN' && (
                <label className="w-full sm:w-72">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Organization scope
                  </span>
                  <select
                    value={overviewOrganizationId}
                    onChange={(event) =>
                      selectOverviewOrganization(event.target.value)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700"
                  >
                    <option value="">All organizations in scope</option>
                    {overviewOrganizations.map((organization) => (
                      <option key={organization.id} value={organization.id}>
                        {organization.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {today.error && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                Unable to load attendance overview: {today.error}
              </p>
            )}

            {session.role === 'SUPER_ADMIN' ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <DashboardMetricCard
                    label="Organizations covered"
                    value={
                      overviewUnavailable
                        ? '—'
                        : overviewMetrics.organizations.length
                    }
                    description={
                      overviewOrganizationId
                        ? 'Organization in selected scope'
                        : 'With eligible employees today'
                    }
                    tone="bg-indigo-100 text-indigo-700"
                    icon="◇"
                    onClick={() => selectOverviewOrganization('')}
                    active={!overviewOrganizationId}
                  />
                  <DashboardMetricCard
                    label="Attendance coverage"
                    value={
                      overviewUnavailable
                        ? '—'
                        : overviewMetrics.coverage === null
                          ? '—'
                          : `${overviewMetrics.coverage}%`
                    }
                    description={`${overviewMetrics.present} of ${overviewMetrics.scheduled} scheduled employees present`}
                    tone="bg-emerald-100 text-emerald-700"
                    icon="✓"
                  />
                  <DashboardMetricCard
                    label="Organizations with follow-up"
                    value={
                      overviewUnavailable
                        ? '—'
                        : overviewMetrics.organizationsWithFollowUp
                    }
                    description="At least one absence or late arrival"
                    tone="bg-amber-100 text-amber-700"
                    icon="!"
                    onClick={() =>
                      applyAttendanceCardFilter('FOLLOW_UP')
                    }
                    active={attendanceCardFilter === 'FOLLOW_UP'}
                  />
                  <DashboardMetricCard
                    label="Employees to follow up"
                    value={overviewUnavailable ? '—' : overviewMetrics.followUp}
                    description="Absent or late today"
                    tone="bg-rose-100 text-rose-700"
                    icon="↗"
                    onClick={() =>
                      applyAttendanceCardFilter('FOLLOW_UP')
                    }
                    active={attendanceCardFilter === 'FOLLOW_UP'}
                  />
                </div>
                {!overviewOrganizationId && overviewMetrics.organizations.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <h3 className="text-sm font-semibold text-slate-800">
                        Organization breakdown
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Choose an organization to open its attendance table.
                      </p>
                    </div>
                    <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto scrollbar-hide">
                      {overviewMetrics.organizations.map((organization) => (
                        <button
                          key={organization.id}
                          type="button"
                          onClick={() =>
                            selectOverviewOrganization(String(organization.id))
                          }
                          className="grid w-full grid-cols-2 items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(5rem,0.7fr))]"
                        >
                          <span className="truncate text-sm font-medium text-slate-800">
                            {organization.name}
                          </span>
                          <span className="text-xs text-slate-500">
                            Coverage{' '}
                            <strong className="text-slate-800">
                              {organization.scheduled > 0
                                ? `${Math.round((organization.present / organization.scheduled) * 100)}%`
                                : '—'}
                            </strong>
                          </span>
                          <span className="text-xs text-slate-500">
                            Present <strong className="text-slate-800">{organization.present}</strong>
                          </span>
                          <span className="text-xs text-slate-500">
                            Absent <strong className="text-slate-800">{organization.absent}</strong>
                          </span>
                          <span className="text-xs text-slate-500">
                            Late <strong className="text-slate-800">{organization.late}</strong>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <DashboardMetricCard
                  label="Checked in now"
                  value={overviewUnavailable ? '—' : overviewMetrics.checkedIn}
                  description="Attendance is open; checkout not recorded"
                  tone="bg-emerald-100 text-emerald-700"
                  icon="●"
                  onClick={() => applyAttendanceCardFilter('WORKING')}
                  active={attendanceCardFilter === 'WORKING'}
                />
                <DashboardMetricCard
                  label="Not checked in"
                  value={overviewUnavailable ? '—' : overviewMetrics.notCheckedIn}
                  description="Scheduled employees marked absent"
                  tone="bg-slate-200 text-slate-700"
                  icon="—"
                  onClick={() => applyAttendanceCardFilter('NOT_CHECKED_IN')}
                  active={attendanceCardFilter === 'NOT_CHECKED_IN'}
                />
                <DashboardMetricCard
                  label="Late arrivals"
                  value={overviewUnavailable ? '—' : overviewMetrics.late}
                  description="Employees with recorded late minutes"
                  tone="bg-amber-100 text-amber-700"
                  icon="!"
                  onClick={() => applyAttendanceCardFilter('LATE')}
                  active={attendanceCardFilter === 'LATE'}
                />
                <DashboardMetricCard
                  label="Needs follow-up"
                  value={overviewUnavailable ? '—' : overviewMetrics.followUp}
                  description="Absent or late today"
                  tone="bg-rose-100 text-rose-700"
                  icon="↗"
                  onClick={() => applyAttendanceCardFilter('FOLLOW_UP')}
                  active={attendanceCardFilter === 'FOLLOW_UP'}
                />
              </div>
            )}
          </section>

          {!overviewUnavailable &&
            (session.role !== 'SUPER_ADMIN' || overviewOrganizationId) && (
            <section aria-label="Today's work-hour totals">
              <div className="mb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Today&apos;s work-hour totals
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {session.role === 'SUPER_ADMIN'
                    ? 'Totals for the selected organization.'
                    : 'Detailed time metrics for your organization.'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <StatCard
                  label="Overtime"
                  value={formatHoursDuration(overviewMetrics.workHours.overtime)}
                  tone="bg-indigo-100 text-indigo-700"
                  icon="+"
                />
                <StatCard
                  label="Total worked"
                  value={formatHoursDuration(overviewMetrics.workHours.worked)}
                  tone="bg-teal-100 text-teal-700"
                  icon="⌚"
                />
                <StatCard
                  label="Task hours"
                  value={formatHoursDuration(overviewMetrics.workHours.task)}
                  tone="bg-slate-100 text-slate-700"
                  icon="◷"
                />
                <StatCard
                  label="Shortfall"
                  value={formatHoursDuration(overviewMetrics.workHours.shortfall)}
                  tone="bg-rose-100 text-rose-700"
                  icon="−"
                />
              </div>
            </section>
          )}
          {!today.error &&
            session.role === 'SUPER_ADMIN' &&
            !overviewOrganizationId && (
            <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              Select one organization to view its overtime, worked time, task hours, and shortfall.
            </p>
          )}
        </>
      )}

      {canViewAdminAttendance && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Monthly Attendance</h3>
              <p className="text-sm text-slate-500">Attendance starts on each employee&apos;s hire date.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={reportMonth} onChange={(event) => { reportSelectionTouched.current = true; setReportMonth(event.target.value); }} className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm">
                {Array.from({ length: 12 }, (_, index) => (
                  <option key={index + 1} value={String(index + 1).padStart(2, '0')}>{new Date(2024, index, 1).toLocaleString([], { month: 'long' })}</option>
                ))}
              </select>
              <input type="number" min="2000" max="2100" value={reportYear} onChange={(event) => { reportSelectionTouched.current = true; setReportYear(event.target.value); }} className="w-24 rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
              <select value={reportEmployeeId} onChange={(event) => setReportEmployeeId(event.target.value)} className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm">
                <option value="">All employees</option>
                {employeeOptions.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              </select>
              <input value={reportDepartment} onChange={(event) => setReportDepartment(event.target.value)} placeholder="Department" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
              <select value={reportStatus} onChange={(event) => setReportStatus(event.target.value as MonthlyReportStatus)} className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm">
                <option value="">All statuses</option>
                <option value="PRESENT">Present</option>
                <option value="ABSENT">Absent</option>
                <option value="LATE">Late</option>
                <option value="HALF_DAY">Half Day</option>
                <option value="LEAVE">Leave</option>
                <option value="HOLIDAY">Corporate Holiday</option>
                <option value="WEEKLY_OFF">Weekly Holiday</option>
              </select>
            </div>
          </div>

          {monthlyReportLoading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading monthly attendance…</div>
          ) : monthlyReportError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{monthlyReportError}</div>
          ) : (
            <div className="overflow-auto rounded-xl border border-slate-200">
              <table className="min-w-220 w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employee Name</th>
                    <th className="px-4 py-3">Organization</th>
                    <th className="px-4 py-3">Employee ID</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Total Present</th>
                    <th className="px-4 py-3">Total Absent</th>
                    <th className="px-4 py-3">Late Count</th>
                    <th className="px-4 py-3">Half Days</th>
                    <th className="px-4 py-3">Leaves</th>
                    <th className="px-4 py-3">Holidays</th>
                    <th className="px-4 py-3">Eligible Workdays / Flexible Equivalents</th>
                    <th className="px-4 py-3">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {monthlyReport?.rows.length ? monthlyReport.rows.map((row) => (
                    <tr key={row.employeeId} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <div>{row.employeeName}</div>
                        <div className={`mt-1 text-xs font-normal ${row.hireDate ? 'text-slate-400' : 'text-amber-600'}`}>
                          {formatHireDate(row.hireDate)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{row.organization?.name ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{row.employeeId}</td>
                      <td className="px-4 py-3 text-slate-600">{row.department ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{row.role}</td>
                      <td className="px-4 py-3 text-slate-600">{row.presentCount.toFixed(2)}</td>
                      <td className="px-4 py-3 text-slate-600">{row.absentCount}</td>
                      <td className="px-4 py-3 text-slate-600">{row.lateCount}</td>
                      <td className="px-4 py-3 text-slate-600">{row.halfDayCount}</td>
                      <td className="px-4 py-3 text-slate-600">{row.leaveCount}</td>
                      <td className="px-4 py-3 text-slate-600">{row.holidayCount}</td>
                      <td className="px-4 py-3 text-slate-600">{row.isFlexible ? `${row.workingDays.toFixed(2)} scheduled · ${row.workingDayEquivalents?.toFixed(2) ?? '0.00'} equiv. (8h)` : row.workingDays.toFixed(2)}</td>
                      <td className="px-4 py-3 text-slate-600">
                        <div className="flex min-w-28 items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.max(0, row.attendancePercent))}%` }} />
                          </div>
                          <span className="w-12 text-right font-medium text-slate-700">{row.attendancePercent}%</span>
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={13} className="px-4 py-10 text-center text-sm text-slate-500">No monthly report rows match the current filters.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
      {canManageShifts && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
                <Clock3 aria-hidden="true" className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Shifts</h3>
                <p className="text-xs text-slate-500">{shifts.length} configured {shifts.length === 1 ? 'shift' : 'shifts'}</p>
              </div>
            </div>
            <AddEntryButton label="Add shift" onClick={() => setShowCreateShift(true)} />
          </div>

          <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 sm:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <UsersRound aria-hidden="true" className="ml-2 h-4 w-4 shrink-0 text-slate-400" />
              <select value={assignEmployeeId} onChange={(e) => setAssignEmployeeId(e.target.value)} aria-label="Select employee" className="w-full min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-slate-700 outline-none">
                <option value="">Select employee</option>
                {employeeOptions.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            </div>
            <select value={assignShiftId} onChange={(e) => setAssignShiftId(e.target.value)} aria-label="Select shift" className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
              <option value="">Select shift</option>
              {shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name} · {shift.organizationName}</option>)}
            </select>
            <button onClick={handleAssignShift} disabled={shiftBusy || !assignEmployeeId || !assignShiftId} className="inline-flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-50 sm:col-span-2 2xl:col-span-1 2xl:w-auto"><ArrowRight aria-hidden="true" className="h-4 w-4" />Assign</button>
          </div>

          <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
            <div className="max-h-72 overflow-auto scrollbar-hide">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Shift</th>
                    <th className="px-3 py-2">Schedule</th>
                    <th className="px-3 py-2">Working days</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {shifts.length === 0 ? (
                    <tr><td colSpan={4} className="px-3 py-8 text-center text-sm text-slate-500">No shifts created yet.</td></tr>
                  ) : shifts.map((shift) => (
                    <tr key={shift.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">{shift.name}</div>
                        <span className="text-xs text-slate-500">{shift.type} · {shift.requiredHours ?? '—'} hrs · {shift.canManage ? 'This organization' : `Shared from ${shift.organizationName}`}</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{shift.startTime && shift.endTime ? `${formatShiftTime(shift.startTime)}–${formatShiftTime(shift.endTime)}` : 'Flexible'}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-600">{formatWorkingDays(workingDaysForShift(shift))}</td>
                      <td className="px-3 py-2.5"><div className="flex justify-end gap-1">
                        {shift.canManage ? <>
                          <button type="button" onClick={() => setEditingShift(shift)} aria-label={`Edit ${shift.name}`} title="Edit shift" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><Pencil aria-hidden="true" className="h-4 w-4" /></button>
                          <button type="button" onClick={() => handleDeleteShift(shift.id)} aria-label={`Delete ${shift.name}`} title="Delete shift" className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 aria-hidden="true" className="h-4 w-4" /></button>
                        </> : <span className="px-2 py-2 text-xs text-slate-400">Shared</span>}
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {employeesError && <p role="alert" className="mt-2 text-sm text-rose-600">Employee list could not be refreshed: {employeesError}</p>}
          {shiftError && <p id="shift-error" className="mt-2 text-sm text-red-600">{shiftError}</p>}
          {shiftSuccess && <p className="mt-2 text-sm text-emerald-600">{shiftSuccess}</p>}
        </div>
      )}
      {canManageShifts && (
        <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                <CalendarDays aria-hidden="true" className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Corporate Holidays</h3>
                <p className="text-xs text-slate-500">Organization-local and shared family holidays</p>
              </div>
            </div>
            {!showHolidayForm && (
              <AddEntryButton label="Add holiday" onClick={handleStartAddHoliday} />
            )}
          </div>

          {showHolidayForm && (
            <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/40 p-3">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <CalendarRange aria-hidden="true" className="h-4 w-4 text-teal-700" />
                  {editingHolidayId == null ? 'New holiday' : 'Edit holiday'}
                </div>
                <button type="button" onClick={resetHolidayForm} aria-label="Close holiday form" title="Close" className="rounded-md p-1.5 text-slate-500 hover:bg-white hover:text-slate-900">
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs font-medium text-slate-600">
                  <span>Holiday name</span>
                  <input
                    value={holidayName}
                    onChange={(event) => setHolidayName(event.target.value)}
                    maxLength={100}
                    placeholder="e.g. Founders Day"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1.5 text-xs font-medium text-slate-600">
                    <span>Start date</span>
                    <input
                      type="date"
                      value={holidayStartDate}
                      onChange={(event) => setHolidayStartDate(event.target.value)}
                      max={holidayEndDate || undefined}
                      className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-800"
                    />
                  </label>
                  <label className="space-y-1.5 text-xs font-medium text-slate-600">
                    <span>End date</span>
                    <input
                      type="date"
                      value={holidayEndDate}
                      onChange={(event) => setHolidayEndDate(event.target.value)}
                      min={holidayStartDate || undefined}
                      className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-800"
                    />
                  </label>
                </div>
              </div>
              <label className="mt-3 inline-flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={holidayFamilyWide}
                  onChange={(event) => setHolidayFamilyWide(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Apply to the organization family
                  <span className="block text-xs text-slate-500">Available when managing the parent organization. Existing local holidays stay local unless explicitly promoted.</span>
                </span>
              </label>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={resetHolidayForm} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
                <button
                  type="button"
                  onClick={() => void handleSaveHoliday()}
                  disabled={!holidayStartDate || !holidayEndDate || !holidayName.trim() || holidaySaving}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {holidaySaving ? 'Saving…' : editingHolidayId == null ? 'Save holiday' : 'Save changes'}
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 scrollbar-hide">
            {holidays.length === 0 ? (
              <div className="px-3 py-7 text-center">
                <CalendarDays aria-hidden="true" className="mx-auto h-5 w-5 text-slate-400" />
                <p className="mt-2 text-sm text-slate-500">No corporate holidays added.</p>
              </div>
            ) : holidays.map((holiday) => (
              <div key={holiday.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <CalendarRange aria-hidden="true" className="h-4 w-4 shrink-0 text-teal-700" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{holiday.name}</p>
                    <p className="text-xs text-slate-500">{formatHolidayRange(holiday)} · {holiday.familyRootOrganizationId != null ? 'Organization family' : 'This organization'}</p>
                  </div>
                </div>
                {holiday.canManage !== false && <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => handleEditHoliday(holiday)} aria-label={`Edit ${holiday.name}`} title="Edit holiday" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                    <Pencil aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => void handleDeleteHoliday(holiday)} aria-label={`Delete ${holiday.name}`} title="Delete holiday" className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 hover:text-rose-700">
                    <Trash2 aria-hidden="true" className="h-4 w-4" />
                  </button>
                </div>}
              </div>
            ))}
          </div>
          {holidayError && <p role="alert" className="mt-2 text-sm text-red-600">{holidayError}</p>}
          {holidaySuccess && <p role="status" className="mt-2 text-sm text-emerald-600">{holidaySuccess}</p>}
        </section>
      )}
      </div>

      {showCreateShift && (
        <AttendanceDialog label="Create shift" onClose={() => setShowCreateShift(false)} busy={shiftBusy}>
          <div className="w-full overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div><h3 className="text-lg font-semibold text-slate-900">New shift</h3><p className="mt-1 text-xs text-slate-500">Set the working hours and weekly holiday.</p></div>
              <button type="button" disabled={shiftBusy} onClick={() => setShowCreateShift(false)} aria-label="Close new shift modal" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X aria-hidden="true" className="h-5 w-5" /></button>
            </div>
            {shiftError && <p role="alert" className="px-5 py-3 text-red-700">{shiftError}</p>}
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium">Shift name<input value={newShift.name} onChange={(e) => setNewShift((prev) => ({ ...prev, name: e.target.value }))} placeholder="Shift name" className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm sm:col-span-2" /></label>
              <label className="grid gap-1 text-sm font-medium">Shift type<select value={newShift.type} onChange={(e) => setNewShift((prev) => ({ ...prev, type: e.target.value as 'FIXED' | 'FLEXIBLE' }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm"><option value="FIXED">Fixed</option><option value="FLEXIBLE">Flexible</option></select></label>
              <label className="grid gap-1 text-sm font-medium">Required hours<input type="number" value={newShift.requiredHours} onChange={(e) => setNewShift((prev) => ({ ...prev, requiredHours: e.target.value }))} placeholder="Required hours" className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
              <label className="grid gap-1 text-sm font-medium">Start time (optional for flexible)<input type="time" value={newShift.startTime} onChange={(e) => setNewShift((prev) => ({ ...prev, startTime: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
              <label className="grid gap-1 text-sm font-medium">End time (optional for flexible)<input type="time" value={newShift.endTime} onChange={(e) => setNewShift((prev) => ({ ...prev, endTime: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
              <label className="grid gap-1 text-sm font-medium">Minimum present hours<input type="number" value={newShift.minPresentHours} onChange={(e) => setNewShift((prev) => ({ ...prev, minPresentHours: e.target.value }))} placeholder="Minimum present hours" className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
              <label className="grid gap-1 text-sm font-medium">Grace period in minutes<input type="number" value={newShift.gracePeriodMinutes} onChange={(e) => setNewShift((prev) => ({ ...prev, gracePeriodMinutes: e.target.value }))} placeholder="Grace period (min)" className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
              <fieldset className="sm:col-span-2">
                <legend className="mb-2 text-sm font-medium text-slate-700">Scheduled workdays</legend>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAY_LABELS.map((label, day) => (
                    <label key={day} className="inline-flex items-center gap-2 rounded-md border border-slate-200 px-2.5 py-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={newShift.workingDays.includes(day)}
                        onChange={() => setNewShift((current) => ({
                          ...current,
                          workingDays: current.workingDays.includes(day)
                            ? current.workingDays.filter((value) => value !== day)
                            : [...current.workingDays, day].sort(),
                        }))}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {newShift.workingDays.length === 0 && <p className="mt-1 text-xs text-red-600">Choose at least one workday.</p>}
              </fieldset>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button type="button" disabled={shiftBusy} onClick={() => setShowCreateShift(false)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700">Cancel</button>
              <button type="button" onClick={handleCreateShift} disabled={shiftBusy || !newShift.name.trim() || newShift.workingDays.length === 0} className="rounded-lg bg-orange-500 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50">Create shift</button>
            </div>
          </div>
        </AttendanceDialog>
      )}

      {editingShift && (
        <AttendanceDialog label="Edit shift" onClose={() => setEditingShift(null)} busy={shiftBusy}>
          <div className="w-full overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 bg-linear-to-r from-orange-50 via-white to-slate-50 px-5 py-4 sm:px-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-100 text-lg text-orange-600 shadow-sm ring-1 ring-orange-200">⏰</div>
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Edit Shift</h3>
                  <p className="mt-1 text-xs text-slate-500">Update the details for this shift assignment.</p>
                </div>
              </div>
              <button
                disabled={shiftBusy} onClick={() => setEditingShift(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-xl text-slate-400 transition hover:border-slate-300 hover:text-slate-600 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
                aria-label="Close edit shift modal"
              >
                ×
              </button>
            </div>

            <div className="space-y-5 px-5 py-5 sm:px-6">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Shift summary</p>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-slate-900">{editingShift.name}</p>
                    <p className="text-sm text-slate-500">{editingShift.type}</p>
                  </div>
                  <span className="inline-flex rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-700 ring-1 ring-orange-200">
                    {editingShift.requiredHours ?? 8} hrs
                  </span>
                </div>
              </div>

              {shiftError && <p role="alert" className="px-5 py-3 text-red-700">{shiftError}</p>}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-1">Shift name</label>
                  <input id="shift-edit-1"
                    value={editingShift.name}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, name: event.target.value } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-2">Type</label>
                  <select id="shift-edit-2"
                    value={editingShift.type}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, type: event.target.value as 'FIXED' | 'FLEXIBLE' } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  >
                    <option value="FIXED">Fixed</option>
                    <option value="FLEXIBLE">Flexible</option>
                    {editingShift.type === 'ROTATIONAL' && <option value="ROTATIONAL" disabled>Rotational (legacy; convert to fixed or flexible)</option>}
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-3">Required hours</label>
                  <input id="shift-edit-3"
                    type="number"
                    value={editingShift.requiredHours ?? 8}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, requiredHours: Number(event.target.value) || 0 } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-4">Start time</label>
                  <input id="shift-edit-4"
                    type="time"
                    value={editingShift.startTime ?? ''}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, startTime: event.target.value } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-5">End time</label>
                  <input id="shift-edit-5"
                    type="time"
                    value={editingShift.endTime ?? ''}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, endTime: event.target.value } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-6">Min present hours</label>
                  <input id="shift-edit-6"
                    type="number"
                    value={editingShift.minPresentHours ?? 5}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, minPresentHours: Number(event.target.value) || 0 } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700" htmlFor="shift-edit-7">Grace period (min)</label>
                  <input id="shift-edit-7"
                    type="number"
                    value={editingShift.gracePeriodMinutes ?? 15}
                    onChange={(event) => setEditingShift((current) => current ? { ...current, gracePeriodMinutes: Number(event.target.value) || 0 } : current)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-orange-400 focus:outline-none focus:ring-4 focus:ring-orange-100"
                  />
                </div>

                <fieldset className="md:col-span-2">
                  <legend className="mb-2 block text-sm font-medium text-slate-700">Scheduled workdays</legend>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAY_LABELS.map((label, day) => {
                      const selectedDays = workingDaysForShift(editingShift);
                      return (
                        <label key={day} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                          <input type="checkbox" checked={selectedDays.includes(day)} onChange={() => setEditingShift((current) => current ? { ...current, workingDays: selectedDays.includes(day) ? selectedDays.filter((value) => value !== day) : [...selectedDays, day].sort() } : current)} />
                          {label}
                        </label>
                      );
                    })}
                  </div>
                  {workingDaysForShift(editingShift).length === 0 && <p className="mt-1 text-xs text-red-600">Choose at least one workday.</p>}
                </fieldset>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
              <button
                disabled={shiftBusy} onClick={() => setEditingShift(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleUpdateShift}
                className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-600 focus:outline-none focus:ring-4 focus:ring-orange-200 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={shiftBusy || !isShiftFormComplete({
                  name: editingShift.name,
                  type: editingShift.type,
                  startTime: editingShift.startTime ?? '',
                  endTime: editingShift.endTime ?? '',
                }) || workingDaysForShift(editingShift).length === 0}
              >
                Save Changes
              </button>
            </div>
          </div>
        </AttendanceDialog>
      )}

      {canViewAdminAttendance ? (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
        <div className={`grid grid-cols-1 gap-3 ${canViewAdminAttendance ? 'md:grid-cols-5' : 'md:grid-cols-3'}`}>
          {canViewAdminAttendance && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Employee</label>
              <select
                value={employeeId}
                onChange={(event) => {
                  setEmployeeId(event.target.value);
                  setAttendanceCardFilter(undefined);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                <option value="">All employees</option>
                {employeeOptions.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              </select>
            </div>
          )}

          {canViewAdminAttendance && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Department</label>
              <input
                value={department}
                onChange={(event) => {
                  setDepartment(event.target.value);
                  setAttendanceCardFilter(undefined);
                  setPage(1);
                }}
                placeholder="Filter by department"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Date</label>
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setAttendanceCardFilter(undefined);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Status</label>
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setAttendanceCardFilter(undefined);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="">All statuses</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="LEAVE">Leave</option>
              <option value="HALF_DAY">Half Day</option>
            </select>
          </div>

          <div className="flex items-end">
            <button onClick={handleResetFilters} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
              Reset Filters
            </button>
          </div>
        </div>
      </div>
      ) : (
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between" aria-label="Attendance history filters">
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">History</label>
            <select
              value={historyRange}
              onChange={(event) => {
                setHistoryRange(event.target.value as '30' | 'all');
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm sm:w-52"
            >
              <option value="30">Recent 30 days</option>
              <option value="all">All attendance</option>
            </select>
          </div>
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">Status</label>
            <select
              value={historyStatus}
              onChange={(event) => {
                setHistoryStatus(event.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm sm:w-52"
            >
              <option value="">All statuses</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="LEAVE">Leave</option>
              <option value="HALF_DAY">Half Day</option>
              <option value="HOLIDAY">Holiday</option>
              <option value="WEEKLY_OFF">Weekly off</option>
            </select>
          </div>
          <p className="text-sm text-slate-500">
            {historyData?.total ?? 0} {historyData?.total === 1 ? 'day' : 'days'}
          </p>
        </section>
      )}

      {canViewAdminAttendance && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Team weekly work hours">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Team work hours</h2>
              <p className="mt-1 text-xs font-medium text-slate-600">{formatWeekRange(selectedTeamWeek.start, selectedTeamWeek.end)}</p>
              <p className="mt-1 text-xs text-slate-500">Flexible attendance is earned from task time: 8 hours equals one working day. Fixed-shift attendance remains based on check-in/out.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2" aria-label="Select team work-hours week">
              <button type="button" onClick={() => setTeamWeekOffset((current) => current - 1)} disabled={teamWeeklyHoursLoading} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Previous week" title="Previous week">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setTeamWeekOffset((current) => Math.min(0, current + 1))} disabled={teamWeekOffset >= 0 || teamWeeklyHoursLoading} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Next week" title="Next week">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className={`max-h-80 overflow-auto transition-opacity ${teamWeeklyHoursLoading ? 'opacity-60' : 'opacity-100'}`} aria-busy={teamWeeklyHoursLoading}>
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Employee</th>
                  <th className="px-4 py-2">Scheduled</th>
                  <th className="px-4 py-2">Worked</th>
                  <th className="px-4 py-2">Attendance</th>
                  <th className="px-4 py-2">Breaks</th>
                  <th className="px-4 py-2">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teamWeeklyHours?.employees.map((employee) => (
                  <tr key={employee.employeeId}>
                    <td className="px-4 py-2 font-medium text-slate-800">
                      {employee.employeeName}
                      <span className="ml-2 text-xs text-slate-400">{employee.department ?? ''}</span>
                    </td>
                    <td className="px-4 py-2 text-slate-600">{employee.isFlexible ? 'Flexible · 8h = 1 day' : `${formatHoursDuration(employee.week.requiredHours)} · ${employee.week.scheduledDays} days`}</td>
                    <td className="px-4 py-2 font-medium text-slate-800">{formatHoursDuration(employee.taskTrackedHours)}</td>
                    <td className="px-4 py-2 text-slate-600">{employee.isFlexible ? `${employee.week.workingDayEquivalents?.toFixed(2) ?? '0.00'} days earned` : formatHoursDuration(employee.week.completedHours)}</td>
                    <td className="px-4 py-2 text-slate-600">{formatHoursDuration(employee.week.breakHours)}</td>
                    <td className="px-4 py-2 text-slate-600">{employee.isFlexible ? `${formatHoursDuration(employee.week.remainingHours)} to next day` : formatHoursDuration(employee.week.remainingHours)}</td>
                  </tr>
                ))}
                {teamWeeklyHours?.employees.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No employees in this scope.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {canViewAdminAttendance ? 'Daily attendance records' : 'Attendance history'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {canViewAdminAttendance
                ? 'Review the selected day across your team.'
                : 'Recent days first. Attendance time and task time are shown separately.'}
            </p>
          </div>
          {!canViewAdminAttendance && (
            <span className="text-xs text-slate-400">
              {attendanceResponse?.total ?? 0} records
            </span>
          )}
        </div>
        <div className="max-h-128 overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr>
                {canViewAdminAttendance && <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Employee</th>}
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Date</th>
                {canViewAdminAttendance ? (
                  <>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Check In</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Check Out</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Working Hours</th>
                  </>
                ) : (
                  <>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Status</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Shift</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Attendance</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Task hours</th>
                  </>
                )}
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Breaks</th>
                {canViewAdminAttendance && (
                  <>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Shift</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Late</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Overtime</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Status</th>
                  </>
                )}
                {canViewAdminAttendance && <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tableLoading ? (
                <tr>
                  <td colSpan={canViewAdminAttendance ? 11 : 6} className="px-5 py-12 text-center text-slate-400">Loading attendance…</td>
                </tr>
              ) : tableError ? (
                <tr>
                  <td colSpan={canViewAdminAttendance ? 11 : 6} className="px-5 py-12 text-center text-sm text-rose-600">{tableError}</td>
                </tr>
              ) : showEmptyState ? (
                <tr>
                  <td colSpan={canViewAdminAttendance ? 11 : 6} className="p-0">
                    <EmptyState title="No attendance records found" description="Try changing date or filters." />
                  </td>
                </tr>
              ) : attendanceRows.map((row) => (
                <tr key={`${row.employeeId}-${row.date}`} className="hover:bg-slate-50 transition-colors">
                  {canViewAdminAttendance && (
                    <td className="px-5 py-4">
                      <Link href={`/dashboard/attendance/employee/${row.employeeId}`} className="font-medium text-slate-900 hover:text-orange-600">
                        {row.employee.name}
                      </Link>
                      <p className="text-xs text-slate-400 mt-1">{[row.employee.organization?.name, row.employee.designation ?? row.employee.department ?? 'Employee'].filter(Boolean).join(' · ')}</p>
                    </td>
                  )}
                  <td className="px-5 py-4 text-slate-600">{new Date(row.date).toLocaleDateString()}</td>
                  {canViewAdminAttendance && <td className="px-5 py-4 text-slate-600">{formatTime(row.checkIn)}</td>}
                  {canViewAdminAttendance && <td className="px-5 py-4 text-slate-600">
                    <div>{formatTime(row.checkOut)}</div>
                    {row.checkOut && row.checkoutSource && (
                      <p className="mt-1 text-xs text-slate-400">
                        {row.checkoutSource === 'AUTO'
                          ? 'Auto-closed'
                          : row.checkoutSource === 'ADMIN_EDIT'
                            ? `Edited${row.checkoutActorName ? ` by ${row.checkoutActorName}` : ''}`
                            : row.checkoutSource === 'USER'
                              ? `Checked out${row.checkoutActorName ? ` by ${row.checkoutActorName}` : ''}`
                              : null}
                      </p>
                    )}
                  </td>}
                  {canViewAdminAttendance ? <td className="px-5 py-4 text-slate-700">
                    <div>
                      {row.workingHours != null || (row.taskHours ?? 0) > 0
                        ? formatHoursDuration(
                            row.workingHours ?? 0,
                          )
                        : '—'}
                    </div>
                    {row.taskHours != null && row.taskHours > 0 && (
                      <p className="mt-1 text-xs text-slate-500">
                        Attendance time · {formatHoursDuration(row.attendanceHours ?? row.workingHours ?? 0)}
                      </p>
                    )}
                    {row.creditedWorkSeconds !== undefined && (
                      <p className="mt-1 text-xs text-teal-700">Flexible credited time</p>
                    )}
                    {(row.taskHours ?? 0) > 0 && (
                      <p className="mt-1 text-xs text-slate-500">
                        Task hours · {formatHoursDuration(row.taskHours ?? 0)}
                      </p>
                    )}
                  </td> : (
                    <>
                      <td className="px-5 py-4"><StatusBadge status={row.status} /></td>
                      <td className="px-5 py-4 text-slate-700">{formatShiftRangeForDisplay(row)}</td>
                      <td className="px-5 py-4 text-slate-600">
                        <span>{formatTime(row.checkIn)}</span>
                        <span className="mx-1.5 text-slate-300">→</span>
                        <span>{formatTime(row.checkOut)}</span>
                      </td>
                      <td className="px-5 py-4 font-medium text-slate-800">
                        {(row.taskHours ?? 0) > 0 ? formatHoursDuration(row.taskHours ?? 0) : '—'}
                      </td>
                    </>
                  )}
                  <td className="px-5 py-4 text-slate-700">
                    <details className="min-w-24">
                      <summary className="cursor-pointer text-xs font-medium">{formatHoursDuration(row.breakHours ?? 0)} · timeline</summary>
                      <ul className="mt-2 space-y-1 text-xs text-slate-500">
                        {row.checkIn && <li>Check in · {formatTime(row.checkIn)}</li>}
                        {(row.breaks ?? []).map((interval) => (
                          <li key={interval.startedAt}>
                            Break · {formatAttendanceTime(interval.startedAt, row.employee.organization?.timezone)}
                            {' - '}{interval.endedAt ? formatAttendanceTime(interval.endedAt, row.employee.organization?.timezone) : 'In progress'}
                          </li>
                        ))}
                        {(row.breaks ?? []).length === 0 && <li>No breaks</li>}
                        {row.checkOut && <li>Check out · {formatTime(row.checkOut)}</li>}
                      </ul>
                    </details>
                  </td>
                  {canViewAdminAttendance && <td className="px-5 py-4 text-slate-700">{formatShiftRangeForDisplay(row)}</td>}
                  {canViewAdminAttendance && <td className="px-5 py-4">
                    {!row.checkIn ? (
                      <span className="text-slate-400">Not checked in</span>
                    ) : row.lateMinutes > 0 ? (
                      <span
                        aria-label={`Late by ${row.lateMinutes} minutes`}
                        title={`${row.lateMinutes} minutes late`}
                        className="inline-flex min-w-max items-center gap-1.5 whitespace-nowrap rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700"
                      >
                        <Clock3 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                        Late {formatLateDuration(row.lateMinutes)}
                      </span>
                    ) : (
                      <span className="text-slate-400">On time</span>
                    )}
                  </td>}
                  {canViewAdminAttendance && <td className="px-5 py-4 text-slate-700">{row.overtimeHours > 0 ? `+${formatHoursDuration(row.overtimeHours)}` : '—'}</td>}
                  {canViewAdminAttendance && <td className="px-5 py-4">
                    <StatusBadge status={row.status} />
                    {row.isShootDay && (
                      <p className="mt-1 text-xs font-medium text-orange-700">
                        {row.shootDuration === 'HALF_DAY' && row.checkIn
                          ? 'Half-day Shoot + Present'
                          : row.shootDuration === 'HALF_DAY'
                            ? 'Half-day Shoot'
                            : row.shootDuration === 'FULL_DAY'
                              ? 'Full-day Shoot'
                        : row.scheduledDayType === 'CORPORATE_HOLIDAY'
                          ? 'Present · holiday shoot'
                          : row.scheduledDayType === 'WEEKLY_OFF'
                            ? 'Present · weekly-off shoot'
                            : 'Shoot day'}
                      </p>
                    )}
                  </td>}
                  {canViewAdminAttendance && (
                    <td className="px-5 py-4 text-right">
                      <button
                        onClick={() => {
                          updateAttendanceMutation.setError(null);
                          setCreateAttendanceError(null);
                          setEditingRecord(row);
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
          <p className="text-sm text-slate-500">Page {attendanceResponse?.page ?? page} of {totalPages}</p>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1} className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">Previous</button>
            <button onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page >= totalPages} className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">Next</button>
          </div>
        </div>
      </div>

      {canViewAdminAttendance && (
        <EditAttendanceModal
          record={editingRecord}
          loading={updateAttendanceMutation.loading || createAttendanceLoading}
          error={createAttendanceError ?? updateAttendanceMutation.error}
          onClose={() => setEditingRecord(null)}
          onSubmit={handleAttendanceUpdate}
        onRecover={() => void handleLegacyRecovery()}
        />
      )}
    </div>
  );
}
