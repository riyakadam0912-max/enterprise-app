'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardStats, getDashboardStats } from '@/api/dashboardApi';
import { checkIn, checkOut, getMyAttendanceSnapshot, getTodayAttendance, type AttendanceRecord, type MyAttendanceResponse, type TodayAttendanceResponse } from '@/api/attendanceApi';
import { getEmployee, type Employee } from '@/api/employeesApi';
import { getLeaveRequests, hrApproveLeaveRequest, managerApproveLeaveRequest, rejectLeaveRequest, type LeaveRequest } from '@/api/leaveRequestsApi';
import { getTask, getTasks, reviewTask, submitTaskWork, updateTask, updateTaskStatus, updateTaskTimer, type Task } from '@/api/tasksApi';
import { createTimesheet, getTimesheetsReport, reviewTimesheet, submitTimesheet, type TimesheetRow } from '@/api/timesheetsApi';
import { apiClient } from '@/api/apiClient';
import { formatHoursDuration } from '@/lib/time-format';
import { useAnalyticsSummary } from '@/hooks/useAnalyticsSummary';
import { useAttendanceSummary, useTodayAttendance } from '@/hooks/useAttendance';
import { getActiveOrganizationId, isSuperAdminSession, useAuthSession } from '@/stores/auth-store';
import { canLoadPersonalAttendance } from '@/utils/auth/personal-attendance';
import TimesheetsReport from './dashboard/TimesheetsReport';
import DashboardChartsSkeleton from './dashboard/DashboardChartsSkeleton';
import CardSkeleton from './dashboard/CardSkeleton';
import { RichTextContent } from './forms/RichTextEditor';
import { TaskTimerSessionsCell } from './tasks/TaskTimerSessionsCell';
import CalendarPage from './CalendarPage';
import ShootAttendanceButton from './attendance/ShootAttendanceButton';

const DashboardCharts = dynamic(() => import('./dashboard/DashboardCharts'), {
  ssr: false,
  loading: () => <DashboardChartsSkeleton />,
});

type DashboardRole = 'SUPER_ADMIN' | 'ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE';
type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'COMPLETED';

type Session = {
  role: DashboardRole;
  userId: number | null;
  employeeId: number | null;
  name: string;
};

function normalizeTaskStatus(value?: string | null): TaskStatus {
  switch (value?.toUpperCase()) {
    case 'IN_PROGRESS':
    case 'SUBMITTED':
    case 'APPROVED':
    case 'REJECTED':
    case 'COMPLETED':
      return value.toUpperCase() as TaskStatus;
    case 'PENDING':
    default:
      return 'PENDING';
  }
}

function formatDate(value?: string | null) {
  if (!value) return 'N/A';
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatHoursCompact(value: number) {
  const minutes = Math.round(value * 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function formatTime(value?: string | null) {
  if (!value) return 'Pending';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
}

function taskTitle(task: Task) {
  return task.taskName ?? 'Untitled task';
}

function taskOwner(task: Task) {
  return task.assignedToUser?.name ?? task.assignee ?? 'Unassigned';
}

function isTaskActive(task: Task) {
  const status = normalizeTaskStatus(task.status);
  return status !== 'APPROVED' && status !== 'REJECTED' && status !== 'COMPLETED';
}

const taskPriorityRank: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

function sortByPriority(tasks: Task[]) {
  return [...tasks].sort((left, right) => {
    const priorityDifference = (taskPriorityRank[left.priority?.toUpperCase() ?? 'LOW'] ?? 4)
      - (taskPriorityRank[right.priority?.toUpperCase() ?? 'LOW'] ?? 4);
    if (priorityDifference !== 0) return priorityDifference;
    const leftDate = left.dueDate ? new Date(left.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const rightDate = right.dueDate ? new Date(right.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    return leftDate - rightDate;
  });
}

function sortTodayTasks(tasks: Task[]) {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const rank = (task: Task) => {
    if (normalizeTaskStatus(task.status) === 'IN_PROGRESS') return 0;
    if (task.dueDate && new Date(task.dueDate).getTime() <= endOfToday.getTime()) return 1;
    return 2;
  };
  return sortByPriority(tasks).sort((a, b) => rank(a) - rank(b));
}

function PriorityBadge({ priority }: { priority?: string | null }) {
  const normalized = priority?.toUpperCase() ?? 'LOW';
  const classes: Record<string, string> = {
    URGENT: 'bg-rose-100 text-rose-700',
    HIGH: 'bg-orange-100 text-orange-700',
    MEDIUM: 'bg-amber-100 text-amber-700',
    LOW: 'bg-slate-100 text-slate-600',
  };
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${classes[normalized] ?? classes.LOW}`}>{normalized}</span>;
}

function sortByDueDate(tasks: Task[]) {
  return [...tasks].sort((left, right) => {
    const leftDate = left.dueDate ? new Date(left.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const rightDate = right.dueDate ? new Date(right.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    return leftDate - rightDate;
  });
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const classes: Record<string, string> = {
    PENDING: 'bg-slate-100 text-slate-700',
    IN_PROGRESS: 'bg-blue-100 text-blue-700',
    SUBMITTED: 'bg-amber-100 text-amber-700',
    APPROVED: 'bg-emerald-100 text-emerald-700',
    REJECTED: 'bg-rose-100 text-rose-700',
    PENDING_MANAGER: 'bg-amber-100 text-amber-700',
    PENDING_HR: 'bg-indigo-100 text-indigo-700',
    CANCELLED: 'bg-slate-100 text-slate-600',
    PRESENT: 'bg-emerald-100 text-emerald-700',
    ABSENT: 'bg-rose-100 text-rose-700',
    HALF_DAY: 'bg-amber-100 text-amber-700',
    LEAVE: 'bg-sky-100 text-sky-700',
  };

  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${classes[normalized] ?? 'bg-slate-100 text-slate-700'}`}>
      {normalized.replace(/_/g, ' ')}
    </span>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-[0_12px_28px_-24px_rgba(15,23,42,0.4)]">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">{label}</p>
      <div className="mt-3 text-[27px] font-semibold tracking-[-0.04em] text-slate-900">{value}</div>
      {hint ? <p className="mt-2 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

function Panel({ title, description, children, action, compact = false }: { title: string; description?: string; children: React.ReactNode; action?: React.ReactNode; compact?: boolean }) {
  return (
    <section className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_16px_45px_-28px_rgba(15,23,42,0.35)]">
      <div className={`flex flex-col gap-2 border-b border-slate-200 bg-slate-50 ${compact ? 'px-4 py-3' : 'px-5 py-4'} sm:flex-row sm:items-center sm:justify-between`}>
        <div>
          <h2 className={`${compact ? 'text-base' : 'text-lg'} mt-1 font-semibold tracking-tight text-slate-900`}>{title}</h2>
          {description ? <p className={`${compact ? 'text-xs' : 'text-sm'} mt-1 text-slate-500`}>{description}</p> : null}
        </div>
        {action}
      </div>
      <div className={compact ? 'p-3 sm:p-4' : 'p-5'}>{children}</div>
    </section>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
    </div>
  );
}

function AttentionRow({
  title,
  detail,
  meta,
  action,
}: {
  title: string;
  detail: string;
  meta: string;
  action: React.ReactNode;
}) {
  return <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <p className="truncate text-[13px] font-semibold text-slate-900">{title}</p>
      <p className="mt-0.5 text-xs text-slate-600">{detail}</p>
      <p className="mt-0.5 text-[11px] text-slate-500">{meta}</p>
    </div>
    <div className="flex shrink-0 flex-wrap gap-1.5">{action}</div>
  </div>;
}

function DashboardHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">{eyebrow}</p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">{title}</h1>
        <p className="text-sm text-slate-500">{description}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

function dateInput(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function weekBounds() {
  const today = new Date();
  const monday = new Date(today);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { from: dateInput(monday), to: dateInput(sunday) };
}

// Retained temporarily while the exact-minute card replaces the legacy inline implementation.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function LegacyTodayTimesheets({ tasks }: { tasks: Task[] }) {
  const bounds = useMemo(weekBounds, []);
  const [rows, setRows] = useState<TimesheetRow[]>([]);
  const [taskId, setTaskId] = useState<number | ''>('');
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(dateInput(new Date()));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await getTimesheetsReport({ dateFrom: bounds.from, dateTo: bounds.to, limit: 100 });
      setRows(result.data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load this week’s timesheets.');
    }
  }, [bounds.from, bounds.to]);

  useEffect(() => { void load(); }, [load]);

  const draftRows = useMemo(() => rows.filter((row) => row.status === 'PENDING' || row.status === 'REJECTED'), [rows]);
  const totalHours = useMemo(() => rows.reduce((total, row) => total + Number(row.hours || 0), 0), [rows]);

  async function addTime(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const task = tasks.find((item) => item.id === taskId);
    const wholeHours = hours.trim() === '' ? 0 : Number(hours);
    const minuteValue = minutes.trim() === '' ? 0 : Number(minutes);
    if (!task || !Number.isInteger(wholeHours) || wholeHours < 0 || !Number.isInteger(minuteValue) || minuteValue < 0 || minuteValue > 59 || (wholeHours === 0 && minuteValue === 0)) {
      setError('Choose a task and enter a duration greater than zero. Minutes must be between 0 and 59.');
      return;
    }
    const parsedHours = Number((wholeHours + minuteValue / 60).toFixed(4));
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await createTimesheet({ task: taskTitle(task), taskId: task.id, project: task.projectRef?.projectName ?? task.project, projectId: task.projectId, date, hours: parsedHours, notes: notes.trim() || null });
      setTaskId('');
      setHours('');
      setMinutes('');
      setNotes('');
      setMessage('Draft time saved.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save time. Your entries were kept.');
    } finally {
      setBusy(false);
    }
  }

  async function submitWeek() {
    if (draftRows.length === 0) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const failures: string[] = [];
      for (const row of draftRows) {
        try {
          await submitTimesheet(row.id);
        } catch (reason) {
          const detail = reason instanceof Error ? reason.message : 'Submission failed';
          const dateLabel = row.date ? row.date.slice(0, 10) : 'date missing';
          failures.push(`${row.task || `Entry #${row.id}`} (${dateLabel}, ${row.hours}h): ${detail}`);
        }
      }
      await load();
      if (failures.length > 0) setError(`Some entries need attention: ${failures.join(', ')}`);
      else setMessage('This week’s draft time was submitted.');
    } finally {
      setBusy(false);
    }
  }

  return <Panel title="This Week’s Time" description="Attendance hours stay separate; log project time explicitly here.">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-2xl font-semibold text-slate-950">{formatHoursCompact(totalHours)}</p><button type="button" onClick={() => void submitWeek()} disabled={busy || draftRows.length === 0} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit Week'}</button></div>
    {message ? <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
    <form onSubmit={addTime} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_150px_auto]"><select aria-label="Task for time entry" value={taskId} onChange={(event) => setTaskId(event.target.value ? Number(event.target.value) : '')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Choose task</option>{tasks.map((task) => <option key={task.id} value={task.id}>{taskTitle(task)}</option>)}</select><input aria-label="Hours" type="number" min="0.01" step="0.25" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="Hours" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" /><input aria-label="Time date" type="date" value={date} min={bounds.from} max={bounds.to} onChange={(event) => setDate(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" /><button type="submit" disabled={busy} className="rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50">Log Time</button><input aria-label="Time note" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note" className="sm:col-span-4 rounded-lg border border-slate-300 px-3 py-2 text-sm" /></form>
  </Panel>;
}

function WeeklyTimeCard({ tasks }: { tasks: Task[] }) {
  const bounds = useMemo(weekBounds, []);
  const [rows, setRows] = useState<TimesheetRow[]>([]);
  const [taskId, setTaskId] = useState<number | ''>('');
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [date, setDate] = useState(dateInput(new Date()));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await getTimesheetsReport({ dateFrom: bounds.from, dateTo: bounds.to, limit: 100 });
      setRows(result.data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load this week’s timesheets.');
    }
  }, [bounds.from, bounds.to]);

  useEffect(() => { void load(); }, [load]);

  const draftRows = useMemo(() => rows.filter((row) => row.status === 'PENDING' || row.status === 'REJECTED'), [rows]);
  const totalHours = useMemo(() => rows.reduce((total, row) => total + Number(row.hours || 0), 0), [rows]);

  async function addTime(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const task = tasks.find((item) => item.id === taskId);
    const wholeHours = hours.trim() === '' ? 0 : Number(hours);
    const minuteValue = minutes.trim() === '' ? 0 : Number(minutes);
    if (!task || !Number.isInteger(wholeHours) || wholeHours < 0 || !Number.isInteger(minuteValue) || minuteValue < 0 || minuteValue > 59 || (wholeHours === 0 && minuteValue === 0)) {
      setError('Choose a task and enter a duration greater than zero. Minutes must be between 0 and 59.');
      return;
    }
    const parsedHours = Number((wholeHours + minuteValue / 60).toFixed(4));
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await createTimesheet({ task: taskTitle(task), taskId: task.id, project: task.projectRef?.projectName ?? task.project, projectId: task.projectId, date, hours: parsedHours, notes: notes.trim() || null });
      setTaskId('');
      setHours('');
      setMinutes('');
      setNotes('');
      setMessage('Draft time saved.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save time. Your entries were kept.');
    } finally {
      setBusy(false);
    }
  }

  async function submitWeek() {
    if (draftRows.length === 0) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const failures: string[] = [];
      for (const row of draftRows) {
        try {
          await submitTimesheet(row.id);
        } catch (reason) {
          failures.push(`${row.task || `Entry #${row.id}`} (${row.date?.slice(0, 10) ?? 'date missing'}, ${row.hours}h): ${reason instanceof Error ? reason.message : 'Submission failed'}`);
        }
      }
      await load();
      if (failures.length > 0) setError(`Some entries need attention: ${failures.join(', ')}`);
      else setMessage('This week’s draft time was submitted.');
    } finally {
      setBusy(false);
    }
  }

  return <Panel title="This Week’s Time" description="Attendance hours stay separate; log project time explicitly here.">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-2xl font-semibold text-slate-950">{formatHoursCompact(totalHours)}</p><button type="button" onClick={() => void submitWeek()} disabled={busy || draftRows.length === 0} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit Week'}</button></div>
    {message ? <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
    <form onSubmit={addTime} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_100px_100px_150px_auto]">
      <select aria-label="Task for time entry" value={taskId} onChange={(event) => setTaskId(event.target.value ? Number(event.target.value) : '')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Choose task</option>{tasks.map((task) => <option key={task.id} value={task.id}>{taskTitle(task)}</option>)}</select>
      <input aria-label="Hours" type="number" min="0" step="1" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="Hours" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
      <input aria-label="Minutes" type="number" min="0" max="59" step="1" value={minutes} onChange={(event) => setMinutes(event.target.value)} placeholder="Minutes" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
      <input aria-label="Time date" type="date" value={date} min={bounds.from} max={bounds.to} onChange={(event) => setDate(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
      <button type="submit" disabled={busy} className="rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50">Log Time</button>
      <input aria-label="Time note" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note" className="sm:col-span-5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
    </form>
  </Panel>;
}

function AdminDashboard({ session }: { session: Session }) {
  const authSession = useAuthSession();
  const personalAttendanceEnabled = canLoadPersonalAttendance(authSession);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [timesheets, setTimesheets] = useState<TimesheetRow[]>([]);
  const [personalAttendance, setPersonalAttendance] = useState<MyAttendanceResponse | null>(null);
  const [leaveBusy, setLeaveBusy] = useState<number | null>(null);
  const [leaveNotice, setLeaveNotice] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [assignableUsers, setAssignableUsers] = useState<Array<{ id: number; name: string; role: string }>>([]);
  const [assignmentBusy, setAssignmentBusy] = useState<number | null>(null);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const todayAttendance = useTodayAttendance();
  const analyticsSummary = useAnalyticsSummary();
  const isHr = session.role === 'HR';
  const isOrganizationAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';

  const refreshAnalytics = useCallback(() => {
    void analyticsSummary.refetch();
  }, [analyticsSummary]);

  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: '#1e293b',
      border: 'none',
      borderRadius: '8px',
      color: '#fff',
      fontSize: '12px',
    }),
    [],
  );

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      void getDashboardStats()
        .then((nextStats) => {
          if (!active) return;
          setStats(nextStats);
        })
        .catch((err) => {
          if (!active) return;
          setStatsError(err instanceof Error ? err.message : 'Failed to load dashboard stats');
        });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    void getLeaveRequests().then(setLeaveRequests).catch(() => undefined);
    void Promise.all([
      getTasks(),
      getTimesheetsReport({ status: 'SUBMITTED', limit: 100 }),
      personalAttendanceEnabled ? getMyAttendanceSnapshot().catch(() => null) : Promise.resolve(null),
      apiClient<Array<{ id: number; name: string; role: string }>>('/users/assignable').catch(() => []),
    ]).then(([nextTasks, nextTimesheets, nextAttendance, nextUsers]) => {
      setTasks(nextTasks);
      setTimesheets(nextTimesheets.data ?? []);
      setPersonalAttendance(nextAttendance);
      setAssignableUsers(nextUsers);
    }).catch(() => undefined);
  }, [personalAttendanceEnabled]);

  const actionableLeaves = useMemo(
    () => leaveRequests.filter((request) => isHr ? request.status === 'PENDING_HR' : request.status === 'PENDING_MANAGER' || request.status === 'PENDING_HR'),
    [isHr, leaveRequests],
  );
  const submittedTimesheets = useMemo(() => timesheets.filter((entry) => entry.status === 'SUBMITTED'), [timesheets]);
  const urgentUnassignedTasks = useMemo(() => sortByPriority(tasks.filter((task) => isTaskActive(task) && ['URGENT', 'CRITICAL'].includes(task.priority?.toUpperCase() ?? '') && !task.assignedToUserId && !task.assignedToId)), [tasks]);
  const attendanceExceptions = useMemo(() => (todayAttendance.data?.rows ?? []).filter((row) => row.lateMinutes > 0 || row.status === 'ABSENT' || Number(row.shortfallHours ?? 0) > 0), [todayAttendance.data?.rows]);
  const attentionCount = actionableLeaves.length + submittedTimesheets.length + urgentUnassignedTasks.length + attendanceExceptions.length;

  const handleAdminAttendance = useCallback(async () => {
    setAttendanceBusy(true);
    try {
      if (personalAttendance?.capabilities?.canCheckOut) await checkOut({});
      else await checkIn({});
      setPersonalAttendance(await getMyAttendanceSnapshot());
    } catch (error) {
      setLeaveNotice(error instanceof Error ? error.message : 'Unable to update attendance.');
    } finally {
      setAttendanceBusy(false);
    }
  }, [personalAttendance?.capabilities?.canCheckOut]);

  const decideLeave = useCallback(async (request: LeaveRequest, decision: 'approve' | 'reject') => {
    setLeaveBusy(request.id);
    setLeaveNotice(null);
    try {
      if (decision === 'approve') {
        await (isHr || isOrganizationAdmin ? hrApproveLeaveRequest(request.id) : managerApproveLeaveRequest(request.id));
      } else {
        await rejectLeaveRequest(request.id);
      }
      setLeaveRequests((current) => current.filter((item) => item.id !== request.id));
      setLeaveNotice(`${request.employee?.name ?? 'Leave request'} was ${decision === 'approve' ? 'approved' : 'rejected'}.`);
    } catch (error) {
      setLeaveNotice(error instanceof Error ? error.message : 'Unable to update this leave request.');
    } finally {
      setLeaveBusy(null);
    }
  }, [isHr]);

  if (!stats && !statsError) {
    return (
      <div className="min-h-full bg-slate-50 p-6">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="h-4 w-56 rounded bg-slate-200" />
          <div className="mt-3 h-3 w-96 rounded bg-slate-100" />
          <div className="mt-6 space-y-3"><div className="h-16 rounded-2xl bg-slate-100" /><div className="h-16 rounded-2xl bg-slate-100" /></div>
        </div>
        <div className="mt-6">
          <DashboardChartsSkeleton />
        </div>
      </div>
    );
  }

  const todayRows = todayAttendance.data?.rows ?? [];
  const summary = todayAttendance.data?.summary;

  return (
    <div className="min-h-full bg-slate-50 p-4 sm:p-6">
      <DashboardHeader eyebrow="Workspace" title="Organization overview" description="A calm snapshot of people, attendance, revenue, and operational follow-up." action={personalAttendance?.capabilities?.canCheckIn || personalAttendance?.capabilities?.canCheckOut ? <button type="button" onClick={() => void handleAdminAttendance()} disabled={attendanceBusy} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{attendanceBusy ? 'Saving…' : personalAttendance?.capabilities?.canCheckOut ? 'Check Out' : 'Check In'}</button> : null} />
      {statsError ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>Could not load live stats: {statsError}</span><button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-100">Retry</button></div> : null}
      {leaveNotice ? <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{leaveNotice}</div> : null}

      <div className="mb-6"><Panel compact title={`Needs Attention${attentionCount > 0 ? ` · ${attentionCount}` : ''}`} description={attentionCount > 0 ? 'Work requiring action in the selected business-unit scope, ranked by urgency.' : 'You’re caught up. The next useful sections are below.'} action={<Link href="/dashboard/leave" className="text-xs font-semibold text-slate-700 underline focus-visible:outline focus-visible:outline-2">Open full queues</Link>}>
        {attentionCount === 0 ? <EmptyState title="You’re caught up" description="No attendance exceptions, urgent unassigned work, or approvals need follow-up right now." /> : <div className="space-y-3">
          {urgentUnassignedTasks.map((task) => <AttentionRow key={`task-${task.id}`} title={taskTitle(task)} detail={`Urgent unassigned work · ${task.projectRef?.projectName ?? task.project ?? 'No project'}`} meta={`Due ${formatDate(task.dueDate)} · Owner: Unassigned`} action={<select aria-label={`Assign ${taskTitle(task)}`} value="" disabled={assignmentBusy === task.id} onChange={(event) => { if (!event.target.value) return; setAssignmentBusy(task.id); void updateTask(task.id, { assignedToUserId: Number(event.target.value) }).then((updated) => { setTasks((current) => current.map((item) => item.id === updated.id ? updated : item)); setLeaveNotice(`${taskTitle(task)} assigned successfully.`); }).catch((error) => setLeaveNotice(error instanceof Error ? error.message : 'Unable to assign this task.')).finally(() => setAssignmentBusy(null)); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"><option value="">{assignmentBusy === task.id ? 'Assigning…' : 'Assign task'}</option>{assignableUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select>} />)}
          {actionableLeaves.map((request) => <AttentionRow key={`leave-${request.id}`} title={`${request.employee?.name ?? 'Employee'} · Leave approval`} detail={`${request.leaveType.replaceAll('_', ' ')} · ${request.reason || 'No reason provided'}`} meta={`${formatDate(request.startDate)} – ${formatDate(request.endDate)} · Owner: ${request.employee?.name ?? 'Unknown'}`} action={<><button type="button" disabled={leaveBusy !== null} onClick={() => void decideLeave(request, 'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{leaveBusy === request.id ? 'Saving…' : 'Approve'}</button><button type="button" disabled={leaveBusy !== null} onClick={() => void decideLeave(request, 'reject')} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Reject</button></>} />)}
          {submittedTimesheets.map((entry) => <AttentionRow key={`time-${entry.id}`} title={`${entry.task} · Timesheet approval`} detail={`${entry.employee?.name ?? entry.createdByUser?.name ?? 'Employee'} · ${entry.hours}h · ${entry.project ?? 'No project'}`} meta={`${formatDate(entry.date)} · Owner: ${entry.employee?.name ?? entry.createdByUser?.name ?? 'Unknown'}`} action={<><button type="button" disabled={reviewBusy === `time-${entry.id}`} onClick={() => { setReviewBusy(`time-${entry.id}`); void reviewTimesheet(entry.id, 'APPROVED').then(() => { setTimesheets((current) => current.filter((item) => item.id !== entry.id)); setLeaveNotice(`${entry.task} timesheet approved.`); }).catch((error) => setLeaveNotice(error instanceof Error ? error.message : 'Unable to approve timesheet.')).finally(() => setReviewBusy(null)); }} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve</button><Link href={`/dashboard/timesheets/${entry.id}/edit`} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Review</Link></>} />)}
          {attendanceExceptions.map((row) => <AttentionRow key={`attendance-${row.employeeId}`} title={`${row.employee.name} · Attendance exception`} detail={row.status === 'ABSENT' ? 'Expected today but not checked in' : row.lateMinutes > 0 ? `Checked in ${row.lateMinutes} minutes late` : `Shortfall of ${row.shortfallHours ?? 0} hours`} meta={`Today · Owner: ${row.employee.name}`} action={<Link href={`/dashboard/attendance?employeeId=${row.employeeId}&date=${row.date.slice(0, 10)}`} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Open attendance</Link>} />)}
        </div>}
      </Panel></div>

      <Panel title="Attendance Today" description="Live snapshot for the current workday.">
        <div className="grid gap-3 md:grid-cols-4">
          <StatCard label="Present" value={String(summary?.present ?? 0)} />
          <StatCard label="Absent" value={String(summary?.absent ?? 0)} />
          <StatCard label="Leave" value={String(summary?.leave ?? 0)} />
          <StatCard label="Half Day" value={String(summary?.halfDay ?? 0)} />
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-red-100 bg-red-50/70 p-4">
            <p className="text-sm font-semibold text-red-700">Late Employees</p>
            <div className="mt-3 space-y-2 text-sm text-slate-700">
              {(todayRows.filter((row) => row.lateMinutes > 0).length === 0) ? <p className="text-slate-500">No late marks today.</p> : todayRows.filter((row) => row.lateMinutes > 0).slice(0, 6).map((row) => <p key={`late-${row.employeeId}`}>{row.employee.name} - {row.lateMinutes} mins</p>)}
            </div>
          </div>
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4">
            <p className="text-sm font-semibold text-indigo-700">Overtime Tracking</p>
            <div className="mt-3 space-y-2 text-sm text-slate-700">
              {(todayRows.filter((row) => row.overtimeHours > 0).length === 0) ? <p className="text-slate-500">No overtime yet.</p> : todayRows.filter((row) => row.overtimeHours > 0).slice(0, 6).map((row) => <p key={`ot-${row.employeeId}`}>{row.employee.name} - +{formatHoursDuration(row.overtimeHours)}</p>)}
            </div>
          </div>
        </div>
      </Panel>

      <div className="mt-4"><CalendarPage weekOnly /></div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_1fr]">
        <Panel title="Recent Activity" description="Latest leave and expense events across the organization.">
          <div className="space-y-3">
            {(stats?.workflow?.recentActivity?.length ?? 0) === 0 ? <EmptyState title="No activity yet" description="Leave and expense events will appear here as they happen." /> : stats?.workflow?.recentActivity?.slice(0, 8).map((activity) => (
              <div key={activity.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{activity.title}</p>
                    <p className="mt-1 text-xs text-slate-500">{formatDate(activity.at)}</p>
                  </div>
                  <StatusBadge status={activity.action} />
                </div>
                <Link href={activity.href} className="mt-2 inline-flex text-sm font-medium text-blue-600 hover:underline">Open record</Link>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Operational Summary" description="Pending leaves and expenses that need follow-up.">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Pending Manager Leaves" value={String(stats?.hr?.pendingManagerLeaves ?? 0)} />
            <StatCard label="Pending HR Leaves" value={String(stats?.hr?.pendingHrLeaves ?? 0)} />
            <StatCard label="Pending Expenses" value={String(stats?.hr?.pendingExpenses ?? 0)} />
            <StatCard label="Attendance Today" value={String(stats?.hr?.attendanceToday?.present ?? 0)} hint="Currently present" />
          </div>
        </Panel>
      </div>

      <div className="mt-6">
        {stats ? (
          <Suspense fallback={<DashboardChartsSkeleton />}>
            <DashboardCharts
              stats={stats}
              analytics={analyticsSummary.data ?? null}
              analyticsLoading={analyticsSummary.isLoading && !analyticsSummary.data}
              analyticsError={analyticsSummary.error instanceof Error ? analyticsSummary.error.message : null}
              analyticsRefreshing={analyticsSummary.isFetching}
              onRefreshAnalytics={refreshAnalytics}
              tooltipStyle={tooltipStyle}
            />
          </Suspense>
        ) : <DashboardChartsSkeleton />}
      </div>

      <div className="mt-6"><TimesheetsReport /></div>
    </div>
  );
}

// Retained for reference while the dashboard workflow is migrated incrementally.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function ManagerDashboardLegacy({ session }: { session: Session }) {
  const authSession = useAuthSession();
  const canLoadTenantAttendance = !isSuperAdminSession(authSession) || getActiveOrganizationId() != null;
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [timesheets, setTimesheets] = useState<TimesheetRow[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<TodayAttendanceResponse | null>(null);
  const [personalAttendance, setPersonalAttendance] = useState<MyAttendanceResponse | null>(null);
  const [actionBusy, setActionBusy] = useState<'check-in' | 'check-out' | null>(null);
  const [leaveBusy, setLeaveBusy] = useState<number | null>(null);
  const [leaveNotice, setLeaveNotice] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [reviewRejectId, setReviewRejectId] = useState<string | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [statsResult, tasksResult, leavesResult, timesheetsResult, attendanceResult, personalAttendanceResult] = await Promise.allSettled([
      getDashboardStats(),
      getTasks(),
      getLeaveRequests(),
      getTimesheetsReport({ status: 'SUBMITTED', limit: 100 }),
      canLoadTenantAttendance ? getTodayAttendance() : Promise.resolve(null),
      getMyAttendanceSnapshot(),
    ]);

    let nextError: string | null = null;
    if (statsResult.status === 'fulfilled') setStats(statsResult.value); else nextError = nextError ?? 'Failed to load manager stats';
    if (tasksResult.status === 'fulfilled') setTasks(tasksResult.value); else nextError = nextError ?? 'Failed to load task list';
    if (leavesResult.status === 'fulfilled') setLeaveRequests(leavesResult.value); else nextError = nextError ?? 'Failed to load leave requests';
    if (timesheetsResult.status === 'fulfilled') setTimesheets(timesheetsResult.value.data ?? []); else nextError = nextError ?? 'Failed to load timesheet approvals';
    if (attendanceResult.status === 'fulfilled' && attendanceResult.value) setTodayAttendance(attendanceResult.value); else if (attendanceResult.status === 'rejected') nextError = nextError ?? 'Failed to load today attendance';
    if (personalAttendanceResult.status === 'fulfilled') setPersonalAttendance(personalAttendanceResult.value);

    setError(nextError);
    setLoading(false);
  }, [canLoadTenantAttendance]);

  useEffect(() => {
    queueMicrotask(() => void loadDashboard());
  }, [loadDashboard]);

  const reviewQueue = useMemo(() => sortByDueDate(tasks).filter((task) => normalizeTaskStatus(task.status) === 'SUBMITTED').slice(0, 6), [tasks]);
  const _activeTasks = useMemo(() => tasks.filter(isTaskActive).length, [tasks]);
  const submittedTimesheets = useMemo(() => timesheets.filter((entry) => entry.status === 'SUBMITTED'), [timesheets]);
  const managerTasks = useMemo(() => sortTodayTasks(tasks.filter((task) => (
    isTaskActive(task)
    && normalizeTaskStatus(task.status) !== 'SUBMITTED'
    && (task.assignedToId === session.employeeId
      || task.assignedToUserId === session.userId
      || task.assignedToUser?.id === session.userId)
  ))).slice(0, 3), [session.employeeId, session.userId, tasks]);
  const currentTimerTask = useMemo(() => managerTasks.find((task) => task.timerSessions?.some((timerSession) => (
    timerSession.userId === session.userId
    && (timerSession.status === 'RUNNING' || timerSession.status === 'PAUSED')
  ))), [managerTasks, session.userId]);
  const handleTaskTimerUpdated = useCallback((updatedTask: Task) => {
    setTasks((currentTasks) => currentTasks.map((task) => (
      task.id === updatedTask.id ? { ...task, ...updatedTask } : task
    )));
  }, []);
  const todayRows = useMemo(() => todayAttendance?.rows ?? [], [todayAttendance?.rows]);
  const todaySummary = todayAttendance?.summary;
  const teamTodayGroups = useMemo(() => [
    { label: 'Checked in', rows: todayRows.filter((row) => ['PRESENT', 'LATE', 'HALF_DAY'].includes(String(row.status).toUpperCase())) },
    { label: 'On approved leave', rows: todayRows.filter((row) => String(row.status).toUpperCase() === 'LEAVE') },
    { label: 'Awaiting check-in', rows: todayRows.filter((row) => ['ABSENT', 'NOT_CHECKED_IN'].includes(String(row.status).toUpperCase())) },
  ], [todayRows]);
  const attendanceExceptions = useMemo(() => todayRows.filter((row) => row.lateMinutes > 0 || row.status === 'ABSENT' || Number(row.shortfallHours ?? 0) > 0), [todayRows]);
  const attentionCount = reviewQueue.length + leaveRequests.filter((request) => request.status === 'PENDING_MANAGER').length + submittedTimesheets.length + attendanceExceptions.length;
  const hasAssignedShift = Boolean(personalAttendance?.shiftDetails) && personalAttendance?.activeAttendance?.kind !== 'REVIEW_REQUIRED';
  const canCheckIn = personalAttendance?.capabilities?.canCheckIn ?? (hasAssignedShift && !personalAttendance?.activeSession && (personalAttendance?.shiftDetails?.type === 'FLEXIBLE' || !personalAttendance?.checkIn));
  const canCheckOut = personalAttendance?.capabilities?.canCheckOut ?? Boolean(personalAttendance?.checkIn && !personalAttendance?.checkOut);

  const decideManagerLeave = useCallback(async (request: LeaveRequest, decision: 'approve' | 'reject') => {
    setLeaveBusy(request.id);
    setLeaveNotice(null);
    try {
      if (decision === 'approve') await managerApproveLeaveRequest(request.id);
      else await rejectLeaveRequest(request.id);
      setLeaveRequests((current) => current.filter((item) => item.id !== request.id));
      setLeaveNotice(`${request.employee?.name ?? 'Leave request'} was ${decision === 'approve' ? 'approved' : 'rejected'}.`);
    } catch (reason) {
      setLeaveNotice(reason instanceof Error ? reason.message : 'Unable to update this leave request.');
    } finally {
      setLeaveBusy(null);
    }
  }, []);

  const reviewManagerTask = useCallback(async (task: Task, decision: 'APPROVED' | 'REJECTED', reason?: string) => {
    setReviewBusy(`task-${task.id}`);
    try {
      await reviewTask(task.id, { decision, remarks: reason });
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setReviewRejectId(null);
      setReviewReason('');
      setLeaveNotice(`${taskTitle(task)} was ${decision === 'APPROVED' ? 'approved' : 'returned for changes'}.`);
    } catch (error) {
      setLeaveNotice(error instanceof Error ? error.message : 'Unable to update this submission.');
    } finally {
      setReviewBusy(null);
    }
  }, []);

  const reviewManagerTimesheet = useCallback(async (entry: TimesheetRow, decision: 'APPROVED' | 'REJECTED', reason?: string) => {
    setReviewBusy(`time-${entry.id}`);
    try {
      await reviewTimesheet(entry.id, decision, reason);
      setTimesheets((current) => current.filter((item) => item.id !== entry.id));
      setReviewRejectId(null);
      setReviewReason('');
      setLeaveNotice(`${entry.task} timesheet was ${decision === 'APPROVED' ? 'approved' : 'returned for changes'}.`);
    } catch (error) {
      setLeaveNotice(error instanceof Error ? error.message : 'Unable to update this timesheet.');
    } finally {
      setReviewBusy(null);
    }
  }, []);

  const handleAttendanceAction = useCallback(async (mode: 'check-in' | 'check-out') => {
    setActionBusy(mode);
    try {
       if (mode === 'check-in') await checkIn({});
       else {
         if (currentTimerTask) await updateTaskTimer(currentTimerTask.id, 'stop');
         await checkOut({});
       }
      await loadDashboard();
    } catch (actionError) {
      await loadDashboard();
      setError(actionError instanceof Error ? actionError.message : 'Unable to update attendance right now.');
    } finally {
      setActionBusy(null);
    }
  }, [currentTimerTask, loadDashboard]);

  if (loading && !stats && reviewQueue.length === 0) {
    return <div className="min-h-full bg-slate-50 p-4 sm:p-6"><div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="h-4 w-56 rounded bg-slate-200" /><div className="mt-3 h-3 w-96 rounded bg-slate-100" /><div className="mt-6 space-y-3"><div className="h-16 rounded-2xl bg-slate-100" /><div className="h-16 rounded-2xl bg-slate-100" /></div></div></div>;
  }

  return (
    <div className="min-h-full bg-slate-50 p-4 sm:p-6">
      <DashboardHeader eyebrow="Team workspace" title="Manager overview" description="Keep reviews, attendance exceptions, and approvals moving." action={canCheckIn || canCheckOut ? <button type="button" onClick={() => void handleAttendanceAction(canCheckOut ? 'check-out' : 'check-in')} disabled={Boolean(actionBusy)} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{actionBusy ? 'Saving…' : canCheckOut ? 'Check Out' : 'Check In'}</button> : null} />
      {error ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><span>{error}</span><button type="button" onClick={() => void loadDashboard()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 shadow-sm hover:bg-amber-100">Retry</button></div> : null}

      <div className="mb-6"><Panel compact title={`Needs Attention${attentionCount > 0 ? ` · ${attentionCount}` : ''}`} description={attentionCount > 0 ? 'Reviews, approvals, and attendance exceptions in your reporting scope.' : 'You’re caught up. The next useful sections are below.'} action={<Link href="/dashboard/tasks" className="text-xs font-semibold text-slate-700 underline">Open full queues</Link>}>
        {attentionCount === 0 ? <EmptyState title="You’re caught up" description="No submissions, approvals, or attendance exceptions need action right now." /> : <div className="space-y-3">
          {reviewQueue.map((task) => <AttentionRow key={`task-${task.id}`} title={`${taskTitle(task)} · Task submission`} detail={`${taskOwner(task)} · ${task.projectRef?.projectName ?? task.project ?? 'No project'}`} meta={`Due ${formatDate(task.dueDate)} · Awaiting your review`} action={reviewRejectId === `task-${task.id}` ? <div className="flex w-full flex-wrap gap-2"><input aria-label={`Reason for returning ${taskTitle(task)}`} value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} placeholder="Reason required to return" className="min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-xs" /><button type="button" disabled={!reviewReason.trim() || reviewBusy !== null} onClick={() => void reviewManagerTask(task, 'REJECTED', reviewReason.trim())} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white">Return</button><button type="button" onClick={() => { setReviewRejectId(null); setReviewReason(''); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold">Cancel</button></div> : <><button type="button" disabled={reviewBusy !== null} onClick={() => void reviewManagerTask(task, 'APPROVED')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{reviewBusy === `task-${task.id}` ? 'Saving…' : 'Approve'}</button><button type="button" disabled={reviewBusy !== null} onClick={() => setReviewRejectId(`task-${task.id}`)} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700">Return</button><Link href={`/dashboard/tasks?task=${task.id}`} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Open</Link></>} />)}
          {leaveRequests.filter((request) => request.status === 'PENDING_MANAGER').map((request) => <AttentionRow key={`leave-${request.id}`} title={`${request.employee?.name ?? 'Employee'} · Leave approval`} detail={`${request.leaveType.replaceAll('_', ' ')} · ${request.reason || 'No reason provided'}`} meta={`${formatDate(request.startDate)} – ${formatDate(request.endDate)} · Owner: ${request.employee?.name ?? 'Unknown'}`} action={<><button type="button" disabled={leaveBusy !== null} onClick={() => void decideManagerLeave(request, 'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{leaveBusy === request.id ? 'Saving…' : 'Approve'}</button><button type="button" disabled={leaveBusy !== null} onClick={() => void decideManagerLeave(request, 'reject')} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700">Reject</button></>} />)}
          {submittedTimesheets.map((entry) => <AttentionRow key={`time-${entry.id}`} title={`${entry.task} · Timesheet approval`} detail={`${entry.employee?.name ?? entry.createdByUser?.name ?? 'Employee'} · ${entry.hours}h · ${entry.project ?? 'No project'}`} meta={`${formatDate(entry.date)} · Awaiting your review`} action={reviewRejectId === `time-${entry.id}` ? <div className="flex w-full flex-wrap gap-2"><input aria-label={`Reason for returning ${entry.task}`} value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} placeholder="Reason required to return" className="min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-xs" /><button type="button" disabled={!reviewReason.trim() || reviewBusy !== null} onClick={() => void reviewManagerTimesheet(entry, 'REJECTED', reviewReason.trim())} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white">Return</button><button type="button" onClick={() => { setReviewRejectId(null); setReviewReason(''); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold">Cancel</button></div> : <><button type="button" disabled={reviewBusy !== null} onClick={() => void reviewManagerTimesheet(entry, 'APPROVED')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white">Approve</button><button type="button" disabled={reviewBusy !== null} onClick={() => setReviewRejectId(`time-${entry.id}`)} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700">Return</button><Link href={`/dashboard/timesheets/${entry.id}/edit`} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Open</Link></>} />)}
          {attendanceExceptions.map((row) => <AttentionRow key={`attendance-${row.employeeId}`} title={`${row.employee.name} · Attendance exception`} detail={row.status === 'ABSENT' ? 'Expected today but not checked in' : row.lateMinutes > 0 ? `Checked in ${row.lateMinutes} minutes late` : `Shortfall of ${row.shortfallHours ?? 0} hours`} meta="Today · Within your reporting scope" action={<Link href={`/dashboard/attendance?employeeId=${row.employeeId}&date=${row.date.slice(0, 10)}`} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Open attendance</Link>} />)}
        </div>}
      </Panel></div>

      <div className="mt-6">
        <Panel title="My Priority Tasks" description="Your assigned open tasks, ordered by priority and due date." action={<Link href="/dashboard/tasks" className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Open tasks</Link>}>
          <div className="space-y-3">
            {currentTimerTask ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">Current timer</p>
                    <p className="mt-1 truncate text-sm font-semibold text-slate-950">{taskTitle(currentTimerTask)}</p>
                  </div>
                   <TaskTimerSessionsCell taskId={currentTimerTask.id} estimateHours={currentTimerTask.estimatedHours} actualHours={currentTimerTask.actualHours} sessions={currentTimerTask.timerSessions} legacyTimerTotalSeconds={currentTimerTask.legacyTimerTotalSeconds} currentUserId={session.userId} canControl showStopLabel onTaskUpdated={handleTaskTimerUpdated} />
                 </div>
               </div>
            ) : null}
            {managerTasks.length === 0 ? <EmptyState title="No open tasks assigned to you" description="Tasks assigned to your manager account will appear here." /> : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {managerTasks.map((task) => (
                  <div key={task.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{taskTitle(task)}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <PriorityBadge priority={task.priority} />
                          <span className="text-xs text-slate-500">Due {formatDate(task.dueDate)}</span>
                          <StatusBadge status={task.status} />
                        </div>
                      </div>
                      <TaskTimerSessionsCell taskId={task.id} estimateHours={task.estimatedHours} actualHours={task.actualHours} sessions={task.timerSessions} legacyTimerTotalSeconds={task.legacyTimerTotalSeconds} currentUserId={session.userId} canControl showStopLabel onTaskUpdated={handleTaskTimerUpdated} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>

      <div className="mt-4"><CalendarPage compact /></div>

      {leaveRequests.some((request) => request.status === 'PENDING_MANAGER') || leaveNotice ? <div className="mt-6"><Panel title="Needs My Decision" description="Review pending leave requests from your direct reports." action={<Link href="/dashboard/leave" className="text-sm font-semibold text-slate-700 underline">Open leave</Link>}>
        {leaveNotice ? <p role="status" className="mb-3 text-sm text-emerald-700">{leaveNotice}</p> : null}
        <div className="space-y-3">{leaveRequests.filter((request) => request.status === 'PENDING_MANAGER').slice(0, 6).map((request) => <div key={request.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-slate-900">{request.employee?.name ?? 'Employee'}</p><p className="mt-1 text-sm text-slate-600">{request.startDate.slice(0, 10)} to {request.endDate.slice(0, 10)} · {request.leaveType.replaceAll('_', ' ')}</p><p className="mt-1 text-xs text-slate-500">{request.reason || 'No reason provided'}</p></div><div className="flex gap-2"><button type="button" disabled={leaveBusy === request.id} onClick={() => void decideManagerLeave(request, 'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve</button><button type="button" disabled={leaveBusy === request.id} onClick={() => void decideManagerLeave(request, 'reject')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">Reject</button></div></div></div>)}</div>
      </Panel></div> : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Panel title="Needs Review" description="Tasks submitted by the team and waiting for attention." action={<Link href="/dashboard/tasks" className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Open tasks</Link>}>
          <div className="space-y-3">
            {reviewQueue.length === 0 ? <EmptyState title="No tasks awaiting review" description="Submitted tasks will appear here as soon as team members send them in." /> : reviewQueue.map((task) => (
              <div key={task.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <Link href={`/dashboard/tasks?task=${task.id}`} className="text-sm font-semibold text-slate-900 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2">{taskTitle(task)}</Link>
                    <p className="mt-1 text-sm text-slate-500">{taskOwner(task)} · Due {formatDate(task.dueDate)}</p>
                  </div>
                  <StatusBadge status={task.status} />
                </div>
                {task.description ? <RichTextContent value={task.description} className="mt-3 line-clamp-2 text-sm text-slate-600" /> : null}
              </div>
            ))}
          </div>
         </Panel>
         <div className="space-y-6">
          <Panel title="Attendance Toggle" description="Use this card to check in or check out quickly.">
            <div className="space-y-4">
              {!hasAssignedShift ? <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Assign an active flexible or fixed shift before checking in.</div> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Check In</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900">{formatTime(personalAttendance?.checkIn ?? null)}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Check Out</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900">{formatTime(personalAttendance?.checkOut ?? null)}</p>
                </div>
              </div>
              <ShootAttendanceButton
                shootDuration={personalAttendance?.shootDuration}
                hasOfficeAttendance={Boolean(personalAttendance?.checkIn)}
                disabled={Boolean(actionBusy) || Boolean(personalAttendance?.checkOut)}
                onSaved={loadDashboard}
                onError={setError}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                {canCheckOut ? <button type="button" onClick={() => void handleAttendanceAction('check-out')} disabled={Boolean(actionBusy)} className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50">{actionBusy === 'check-out' ? 'Checking out...' : 'Check Out'}</button> : null}
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                Shift: {personalAttendance?.shiftDetails ? `${personalAttendance.shiftDetails.startTime ?? '--'} - ${personalAttendance.shiftDetails.endTime ?? '--'} (${personalAttendance.shiftDetails.type})` : 'Unassigned'}
              </div>
            </div>
          </Panel>

          <Panel title="Team Today" description="Attendance snapshot, late marks, and overtime for the current day.">
            {todayAttendance ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="Present" value={String(todaySummary?.present ?? 0)} />
                  <StatCard label="Absent" value={String(todaySummary?.absent ?? 0)} />
                  <StatCard label="Leave" value={String(todaySummary?.leave ?? 0)} />
                  <StatCard label="Half Day" value={String(todaySummary?.halfDay ?? 0)} />
                </div>
                 <div className="mt-5 space-y-5">
                   {teamTodayGroups.map((group) => group.rows.length > 0 ? <div key={group.label}><h3 className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{group.label}</h3><div className="space-y-3">{group.rows.slice(0, 6).map((row) => (
                     <div key={row.employeeId} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{row.employee.name}</p>
                          <p className="mt-1 text-xs text-slate-500">{row.employee.department ?? 'No department'} · {row.employee.designation ?? 'No designation'}</p>
                        </div>
                        <StatusBadge status={row.status} />
                      </div>
                      <div className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-3">
                        <p>Check in: {formatTime(row.checkIn)}</p>
                        <p>Check out: {formatTime(row.checkOut)}</p>
                        <p>Late: {row.lateMinutes} mins</p>
                      </div>
                     </div>
                   ))}</div></div> : null)}
                  {todayRows.length === 0 ? <EmptyState title="No attendance data" description="Today’s attendance snapshot will appear here once records are available." /> : null}
                </div>
              </>
            ) : <EmptyState title="Attendance unavailable" description="Today’s team attendance will appear once the backend responds." />}
          </Panel>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Panel title="Recent Activity" description="Latest leave and expense events across the organization.">
          <div className="space-y-3">
            {(stats?.workflow?.recentActivity?.length ?? 0) === 0 ? <EmptyState title="No activity yet" description="Leave and expense events will appear here as they happen." /> : stats?.workflow?.recentActivity?.slice(0, 8).map((activity) => (
              <div key={activity.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{activity.title}</p>
                    <p className="mt-1 text-xs text-slate-500">{formatDate(activity.at)}</p>
                  </div>
                  <StatusBadge status={activity.action} />
                </div>
                <Link href={activity.href} className="mt-2 inline-flex text-sm font-medium text-blue-600 hover:underline">Open record</Link>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Operational Summary" description="Pending leaves and expenses that need follow-up.">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Pending Manager Leaves" value={String(stats?.hr?.pendingManagerLeaves ?? 0)} />
            <StatCard label="Pending HR Leaves" value={String(stats?.hr?.pendingHrLeaves ?? 0)} />
            <StatCard label="Pending Expenses" value={String(stats?.hr?.pendingExpenses ?? 0)} />
            <StatCard label="Attendance Today" value={String(stats?.hr?.attendanceToday?.present ?? 0)} hint="Currently present" />
          </div>
        </Panel>
      </div>
    </div>
  );
}

function ManagerDashboard({ session }: { session: Session }) {
  const authSession = useAuthSession();
  const canLoadTenantAttendance = !isSuperAdminSession(authSession) || getActiveOrganizationId() != null;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [timesheets, setTimesheets] = useState<TimesheetRow[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<TodayAttendanceResponse | null>(null);
  const [personalAttendance, setPersonalAttendance] = useState<MyAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reviewKey, setReviewKey] = useState<string | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [tasksResult, timesheetsResult, leavesResult, attendanceResult, personalResult] = await Promise.allSettled([
      getTasks(),
      getTimesheetsReport({ status: 'SUBMITTED', limit: 100 }),
      getLeaveRequests(),
      canLoadTenantAttendance ? getTodayAttendance() : Promise.resolve(null),
      getMyAttendanceSnapshot(),
    ]);
    const errors: string[] = [];
    if (tasksResult.status === 'fulfilled') setTasks(tasksResult.value); else errors.push('tasks');
    if (timesheetsResult.status === 'fulfilled') setTimesheets(timesheetsResult.value.data ?? []); else errors.push('timesheets');
    if (leavesResult.status === 'fulfilled') setLeaveRequests(leavesResult.value); else errors.push('leave');
    if (attendanceResult.status === 'fulfilled' && attendanceResult.value) setTodayAttendance(attendanceResult.value); else if (attendanceResult.status === 'rejected') errors.push('attendance');
    if (personalResult.status === 'fulfilled') setPersonalAttendance(personalResult.value);
    setError(errors.length ? `Some dashboard data could not be loaded: ${errors.join(', ')}.` : null);
    setLoading(false);
  }, [canLoadTenantAttendance]);

  useEffect(() => { void load(); }, [load]);

  const submittedTasks = useMemo(() => sortByDueDate(tasks).filter((task) => normalizeTaskStatus(task.status) === 'SUBMITTED'), [tasks]);
  const submittedTimesheets = useMemo(() => timesheets.filter((entry) => entry.status === 'SUBMITTED').sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime()), [timesheets]);
  const pendingLeaves = useMemo(() => leaveRequests.filter((request) => request.status === 'PENDING_MANAGER'), [leaveRequests]);
  const attendanceExceptions = useMemo(() => (todayAttendance?.rows ?? []).filter((row) => row.lateMinutes > 0 || row.status === 'ABSENT' || Number(row.shortfallHours ?? 0) > 0), [todayAttendance?.rows]);
  const priorityTasks = useMemo(() => sortTodayTasks(tasks.filter((task) => isTaskActive(task) && normalizeTaskStatus(task.status) !== 'SUBMITTED' && (task.assignedToId === session.employeeId || task.assignedToUserId === session.userId || task.assignedToUser?.id === session.userId))).slice(0, 3), [session.employeeId, session.userId, tasks]);
  const currentTimerTask = useMemo(() => priorityTasks.find((task) => task.timerSessions?.some((timer) => timer.userId === session.userId && (timer.status === 'RUNNING' || timer.status === 'PAUSED'))), [priorityTasks, session.userId]);

  type QueueItem = { key: string; kind: 'task' | 'leave' | 'timesheet' | 'attendance'; title: string; context: string; meta: string; rank: number; record: Task | LeaveRequest | TimesheetRow | AttendanceRecord };
  const queue = useMemo<QueueItem[]>(() => [
    ...submittedTasks.map((task) => ({ key: `task-${task.id}`, kind: 'task' as const, title: taskTitle(task), context: `${taskOwner(task)} · ${task.projectRef?.projectName ?? task.project ?? 'Task submission'}`, meta: `Due ${formatDate(task.dueDate)} · Submission to review`, rank: 0, record: task })),
    ...pendingLeaves.map((request) => ({ key: `leave-${request.id}`, kind: 'leave' as const, title: `${request.employee?.name ?? 'Employee'} · Leave approval`, context: `${request.leaveType.replaceAll('_', ' ')} · ${request.reason || 'No reason provided'}`, meta: `${formatDate(request.startDate)} – ${formatDate(request.endDate)} · Waiting for approval`, rank: 1, record: request })),
    ...submittedTimesheets.map((entry) => ({ key: `time-${entry.id}`, kind: 'timesheet' as const, title: `${entry.task} · Timesheet approval`, context: `${entry.employee?.name ?? entry.createdByUser?.name ?? 'Employee'} · ${formatHoursCompact(entry.hours)}${entry.project ? ` · ${entry.project}` : ''}`, meta: `${formatDate(entry.date)} · Waiting for approval`, rank: 2, record: entry })),
    ...attendanceExceptions.map((row) => ({ key: `attendance-${row.employeeId}`, kind: 'attendance' as const, title: `${row.employee.name} · Attendance exception`, context: row.status === 'ABSENT' ? 'Expected today but not checked in' : row.lateMinutes > 0 ? `Checked in ${row.lateMinutes} min late` : `Shortfall of ${formatHoursCompact(Number(row.shortfallHours ?? 0))}`, meta: 'Today · Within your reporting scope', rank: 3, record: row })),
  ].sort((left, right) => left.rank - right.rank), [attendanceExceptions, pendingLeaves, submittedTasks, submittedTimesheets]);

  const visibleQueue = showAll ? queue : queue.slice(0, 3);
  const reviewTarget = reviewKey ? queue.find((item) => item.key === reviewKey) ?? null : null;
  const todayRows = todayAttendance?.rows ?? [];
  const teamGroups = [
    { label: 'Checked in', rows: todayRows.filter((row) => ['PRESENT', 'LATE', 'HALF_DAY'].includes(String(row.status).toUpperCase())) },
    { label: 'On approved leave', rows: todayRows.filter((row) => row.status === 'LEAVE') },
    { label: 'Awaiting check-in', rows: todayRows.filter((row) => ['ABSENT', 'NOT_CHECKED_IN'].includes(String(row.status).toUpperCase())) },
  ].filter((group) => group.rows.length > 0);
  const hasAssignedShift = Boolean(personalAttendance?.shiftDetails) && personalAttendance?.activeAttendance?.kind !== 'REVIEW_REQUIRED';
  const canCheckIn = personalAttendance?.capabilities?.canCheckIn ?? Boolean(hasAssignedShift && !personalAttendance?.activeSession);
  const canCheckOut = personalAttendance?.capabilities?.canCheckOut ?? Boolean(personalAttendance?.checkIn && !personalAttendance?.checkOut);
  const managerCheckInDue = canCheckIn && !personalAttendance?.checkIn;

  function removeQueueRecord(item: QueueItem) {
    if (item.kind === 'task') setTasks((current) => current.filter((task) => task.id !== item.record.id));
    if (item.kind === 'leave') setLeaveRequests((current) => current.filter((request) => request.id !== item.record.id));
    if (item.kind === 'timesheet') setTimesheets((current) => current.filter((entry) => entry.id !== item.record.id));
  }

  async function approve(item: QueueItem) {
    setBusy(item.key);
    try {
      if (item.kind === 'task') await reviewTask((item.record as Task).id, { decision: 'APPROVED' });
      if (item.kind === 'leave') await managerApproveLeaveRequest((item.record as LeaveRequest).id);
      if (item.kind === 'timesheet') await reviewTimesheet((item.record as TimesheetRow).id, 'APPROVED');
      removeQueueRecord(item);
      setNotice(item.kind === 'leave' ? `${(item.record as LeaveRequest).employee?.name ?? 'Leave request'} was approved.` : `${item.title} approved.`);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Unable to complete this action.');
    } finally { setBusy(null); }
  }

  async function returnItem() {
    if (!reviewTarget || !reviewReason.trim()) return;
    setBusy(reviewTarget.key);
    try {
      if (reviewTarget.kind === 'task') await reviewTask((reviewTarget.record as Task).id, { decision: 'REJECTED', remarks: reviewReason.trim() });
      if (reviewTarget.kind === 'leave') await rejectLeaveRequest((reviewTarget.record as LeaveRequest).id, reviewReason.trim());
      if (reviewTarget.kind === 'timesheet') await reviewTimesheet((reviewTarget.record as TimesheetRow).id, 'REJECTED', reviewReason.trim());
      removeQueueRecord(reviewTarget);
      setNotice(`${reviewTarget.title} returned.`);
      setReviewKey(null);
      setReviewReason('');
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Unable to return this item.');
    } finally { setBusy(null); }
  }

  async function attendanceAction() {
    setBusy('attendance');
    try {
      if (canCheckOut) {
        if (currentTimerTask) await updateTaskTimer(currentTimerTask.id, 'stop');
        await checkOut({});
      } else await checkIn({});
      setPersonalAttendance(await getMyAttendanceSnapshot());
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Unable to update attendance.'); }
    finally { setBusy(null); }
  }

  if (loading) return <div className="min-h-full bg-slate-50 p-4 sm:p-6"><div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="h-4 w-48 rounded bg-slate-200" /><div className="mt-4 space-y-2"><div className="h-14 rounded-xl bg-slate-100" /><div className="h-14 rounded-xl bg-slate-100" /></div></div></div>;

  return <div className="min-h-full bg-slate-50 p-4 sm:p-6">
    <DashboardHeader eyebrow="Team workspace" title="Manager dashboard" description="Finish reviews, approvals, and attendance follow-up." />
    {error ? <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</p> : null}
    {notice ? <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]">
      <div className={managerCheckInDue ? 'order-2 lg:order-1' : 'order-1 lg:order-1'}>
      <Panel compact title={`Needs Attention${queue.length ? ` · ${queue.length}` : ''}`} description={queue.length ? 'Your mixed review queue, ranked by urgency.' : 'You’re caught up. The next useful sections are below.'}>
      {queue.length === 0 ? <EmptyState title="You’re caught up" description="No submissions, approvals, or attendance exceptions need action right now." /> : <div className="space-y-2">
        {visibleQueue.map((item) => <AttentionRow key={item.key} title={item.title} detail={item.context} meta={item.meta} action={item.kind === 'attendance' ? <Link href={`/dashboard/attendance?employeeId=${(item.record as AttendanceRecord).employeeId}&date=${(item.record as AttendanceRecord).date.slice(0, 10)}`} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">Open</Link> : <><button type="button" disabled={busy !== null} onClick={() => void approve(item)} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{busy === item.key ? 'Saving…' : 'Approve'}</button><button type="button" aria-label={`More options for ${item.title}`} onClick={() => { setReviewKey(item.key); setReviewReason(''); }} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">⋯</button></>} />)}
        {reviewTarget ? <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs font-semibold text-slate-900">Review {reviewTarget.title}</p><p className="mt-1 text-xs text-slate-500">Open the record for full details or provide a reason to return it.</p><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input aria-label="Return reason" value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} placeholder="Reason required to return" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs" /><Link href={reviewTarget.kind === 'task' ? `/dashboard/tasks?task=${(reviewTarget.record as Task).id}` : reviewTarget.kind === 'timesheet' ? `/dashboard/timesheets/${(reviewTarget.record as TimesheetRow).id}/edit` : '/dashboard/leave'} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">Open record</Link><button type="button" disabled={!reviewReason.trim() || busy !== null} onClick={() => void returnItem()} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white">Return</button><button type="button" onClick={() => setReviewKey(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">Close</button></div></div> : null}
        {queue.length > 3 ? <button type="button" onClick={() => setShowAll((current) => !current)} className="pt-1 text-xs font-semibold text-slate-700 underline">{showAll ? 'Show less' : `View all ${queue.length}`}</button> : null}
      </div>}
    </Panel>
      </div>
      <div className={managerCheckInDue ? 'order-1 lg:order-2' : 'order-2 lg:order-2'}>
      <Panel compact title="My Attendance" description="Your shift and today’s attendance.">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Status</p><div className="mt-1"><StatusBadge status={personalAttendance?.status ?? 'NOT_STARTED'} /></div></div>
            <div className="text-right text-xs text-slate-500"><p>Shift</p><p className="mt-1 font-semibold text-slate-800">{personalAttendance?.shiftDetails ? `${personalAttendance.shiftDetails.startTime ?? '--'} – ${personalAttendance.shiftDetails.endTime ?? '--'}` : 'Unassigned'}</p></div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"><p className="text-slate-500">Check-in time</p><p className="mt-1 font-semibold text-slate-900">{formatTime(personalAttendance?.checkIn)}</p></div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"><p className="text-slate-500">Checked out</p><p className="mt-1 font-semibold text-slate-900">{formatTime(personalAttendance?.checkOut)}</p></div>
          </div>
          {!hasAssignedShift ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">An active shift is required before checking in.</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            {canCheckIn || canCheckOut ? <button type="button" onClick={() => void attendanceAction()} disabled={busy !== null} className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50">{busy === 'attendance' ? 'Saving…' : canCheckOut ? 'Check Out' : 'Check In'}</button> : null}
            <ShootAttendanceButton shootDuration={personalAttendance?.shootDuration} hasOfficeAttendance={Boolean(personalAttendance?.checkIn)} disabled={busy !== null || Boolean(personalAttendance?.checkOut)} onSaved={async () => setPersonalAttendance(await getMyAttendanceSnapshot())} onError={setNotice} />
          </div>
          <div className="mt-4 min-w-0"><CalendarPage weekOnly /></div>
        </div>
      </Panel>
      </div>
    </div>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]">
      <Panel compact title="My Tasks" action={<Link href="/dashboard/tasks" className="text-xs font-semibold text-slate-700 underline">View all</Link>}>
        <div className="space-y-2">{priorityTasks.length ? priorityTasks.slice(0, 3).map((task) => <div key={task.id} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"><div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><Link href={`/dashboard/tasks?task=${task.id}`} className="truncate text-xs font-semibold text-slate-900 underline-offset-2 hover:underline">{taskTitle(task)}</Link><div className="mt-1 flex flex-wrap items-center gap-1.5"><StatusBadge status={task.status} /><span className="text-[11px] text-slate-500">Due {formatDate(task.dueDate)}</span><span className="text-[11px] text-slate-500">Tracked {formatHoursCompact(Number(task.actualHours ?? ((task.legacyTimerTotalSeconds ?? 0) / 3600)))}</span></div></div><TaskTimerSessionsCell taskId={task.id} estimateHours={task.estimatedHours} actualHours={task.actualHours} sessions={task.timerSessions} legacyTimerTotalSeconds={task.legacyTimerTotalSeconds} currentUserId={session.userId} canControl showStopLabel onTaskUpdated={(updated) => setTasks((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item))} /></div></div>) : <EmptyState title="No open tasks" description="Assigned work will appear here." />}</div>
      </Panel>
      <Panel compact title="Team Today" action={<Link href="/dashboard/attendance" className="text-xs font-semibold text-slate-700 underline">View attendance</Link>}>
        <div className="space-y-3">{teamGroups.length ? teamGroups.map((group) => <div key={group.label}><div className="flex items-center justify-between text-xs"><span className="font-semibold text-slate-800">{group.label}</span><span className="text-slate-500">{group.rows.length}</span></div><div className="mt-1.5 space-y-1">{group.rows.slice(0, 4).map((row) => <div key={row.employeeId} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"><span className="min-w-0 truncate font-medium text-slate-800">{row.employee.name}</span><span className="shrink-0 text-slate-500">{row.status === 'ABSENT' ? 'Follow up' : row.checkIn ? formatTime(row.checkIn) : <StatusBadge status={row.status} />}</span></div>)}</div></div>) : <EmptyState title="No team data" description="Today’s attendance will appear here." />}</div>
      </Panel>
    </div>
  </div>;
}

function EmployeeDashboard({ session }: { session: Session }) {
  const router = useRouter();
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [attendance, setAttendance] = useState<MyAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<'check-in' | 'check-out' | null>(null);
  const monthKey = new Date().toISOString().slice(0, 7);
  const [taskBusy, setTaskBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submittingTaskId, setSubmittingTaskId] = useState<number | null>(null);
  const [submissionLink, setSubmissionLink] = useState('');
  const [submissionNote, setSubmissionNote] = useState('');
  const attendanceSummary = useAttendanceSummary(monthKey, session.employeeId ?? undefined);

  const loadDashboard = useCallback(async () => {
    if (!session.employeeId) {
      setEmployee(null);
      setTasks([]);
      setAttendance(null);
      setLoading(false);
      setError('Employee profile is not linked yet.');
      return;
    }

    setLoading(true);
    setError(null);

    const [employeeResult, tasksResult, attendanceResult] = await Promise.allSettled([
      getEmployee(session.employeeId),
      getTasks(),
      getMyAttendanceSnapshot(),
    ]);

    let nextError: string | null = null;

    if (employeeResult.status === 'fulfilled') setEmployee(employeeResult.value); else nextError = nextError ?? 'Failed to load your profile';
    if (tasksResult.status === 'fulfilled') setTasks(tasksResult.value); else nextError = nextError ?? 'Failed to load your tasks';
    if (attendanceResult.status === 'fulfilled') setAttendance(attendanceResult.value); else nextError = nextError ?? 'Failed to load your attendance status';

    setError(nextError);
    setLoading(false);
  }, [session.employeeId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const myTasks = useMemo(() => tasks.filter((task) => (
    task.assignedToId === session.employeeId
    || task.assignedToUserId === session.userId
    || task.assignedToUser?.id === session.userId
  )), [session.employeeId, session.userId, tasks]);
  const priorityTasks = useMemo(() => sortTodayTasks(myTasks.filter(isTaskActive)), [myTasks]);
  const returnedTasks = useMemo(() => myTasks.filter((task) => normalizeTaskStatus(task.status) === 'REJECTED'), [myTasks]);
  const lastActiveTask = useMemo(() => {
    const candidates = myTasks.filter((task) => normalizeTaskStatus(task.status) === 'IN_PROGRESS')
      .flatMap((task) => (task.timerSessions ?? []).filter((timer) => timer.userId === session.userId)
        .map((timer) => ({ task, updatedAt: new Date(timer.updatedAt).getTime() })))
      .filter((entry) => Number.isFinite(entry.updatedAt))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (!candidates.length || (candidates[1] && candidates[0].updatedAt === candidates[1].updatedAt && candidates[0].task.id !== candidates[1].task.id)) return null;
    return candidates[0].task;
  }, [myTasks, session.userId]);
  const currentTimerTask = useMemo(() => priorityTasks.find((task) => task.timerSessions?.some((timerSession) => (
    timerSession.userId === session.userId
    && (timerSession.status === 'RUNNING' || timerSession.status === 'PAUSED')
  ))), [priorityTasks, session.userId]);
  const handleTaskTimerUpdated = useCallback((updatedTask: Task) => {
    setTasks((currentTasks) => currentTasks.map((task) => (
      task.id === updatedTask.id ? { ...task, ...updatedTask } : task
    )));
  }, []);
  const hasAssignedShift = Boolean(attendance?.shiftDetails) && attendance?.activeAttendance?.kind !== 'REVIEW_REQUIRED';
  const canCheckIn = attendance?.capabilities?.canCheckIn ?? (hasAssignedShift && !attendance?.activeSession && (attendance?.shiftDetails?.type === 'FLEXIBLE' || !attendance?.checkIn));
  const canCheckOut = attendance?.capabilities?.canCheckOut ?? Boolean(attendance?.checkIn && !attendance?.checkOut);

  const handleAttendanceAction = useCallback(async (mode: 'check-in' | 'check-out') => {
    if (!session.employeeId) return;
    setActionBusy(mode);
    try {
       if (mode === 'check-in') await checkIn({});
       else {
         if (currentTimerTask) await updateTaskTimer(currentTimerTask.id, 'stop');
         await checkOut({});
       }
      await loadDashboard();
    } catch (err) {
      await loadDashboard();
      setError(err instanceof Error ? err.message : 'Unable to update attendance right now.');
    } finally {
      setActionBusy(null);
    }
  }, [currentTimerTask, loadDashboard, session.employeeId]);

  const startTask = async (task: Task) => {
    if (taskBusy !== null) return;
    setTaskBusy(task.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateTaskStatus(task.id, 'IN_PROGRESS');
      handleTaskTimerUpdated(updated);
      setNotice(`${taskTitle(task)} started.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start this task. Please try again.');
    } finally {
      setTaskBusy(null);
    }
  };

  const completeTask = async (task: Task) => {
    if (taskBusy !== null) return;
    setTaskBusy(task.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateTaskStatus(task.id, 'COMPLETED');
      handleTaskTimerUpdated(updated);
      setNotice(`${taskTitle(task)} marked done.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark this task done. Please try again.');
    } finally {
      setTaskBusy(null);
    }
  };

  const checkInAndResume = async () => {
    if (!lastActiveTask || actionBusy) return;
    setActionBusy('check-in');
    setError(null);
    setNotice(null);
    try {
      await checkIn({});
    } catch (err) {
      await loadDashboard();
      setError(err instanceof Error ? err.message : 'Unable to check in. Please try again.');
      setActionBusy(null);
      return;
    }
    try {
      const task = await getTask(lastActiveTask.id);
      const assigned = task.assignedToId === session.employeeId || task.assignedToUserId === session.userId || task.assignedToUser?.id === session.userId;
      if (!assigned || normalizeTaskStatus(task.status) !== 'IN_PROGRESS') throw new Error('Task no longer available');
      router.push(`/dashboard/tasks?task=${task.id}`);
    } catch {
      await loadDashboard();
      setNotice('Check-in succeeded, but your previous task is no longer available. Choose a task from My Tasks.');
    } finally {
      setActionBusy(null);
    }
  };

  const sendForReview = async (task: Task) => {
    if (taskBusy !== null) return;
    setTaskBusy(task.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await submitTaskWork(task.id, { submissionLink: submissionLink.trim(), note: submissionNote.trim() });
      handleTaskTimerUpdated(updated);
      setSubmittingTaskId(null);
      setSubmissionLink('');
      setSubmissionNote('');
      setNotice(`${taskTitle(task)} sent for review.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit this task. Your inputs have been kept.');
    } finally {
      setTaskBusy(null);
    }
  };

  if (loading && !employee && myTasks.length === 0) {
    return <div className="min-h-full bg-slate-50 p-4 sm:p-6"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, index) => <CardSkeleton key={index} />)}</div></div>;
  }

  const quickActions = [
    { title: 'Tasks', href: '/dashboard/tasks', description: 'Review your assigned work.' },
    { title: 'Attendance', href: '/dashboard/attendance', description: 'Check in and track time.' },
    { title: 'Leave', href: '/dashboard/leave', description: 'Apply for time off.' },
    { title: 'Payslips', href: '/dashboard/payslips', description: 'View salary slips.' },
    { title: 'Profile', href: '/dashboard/profile', description: 'Update personal details.' },
  ];
  const employeeCheckInDue = canCheckIn && !attendance?.checkIn;

  return (
    <div className="min-h-full bg-slate-50 p-4 sm:p-6">
      <DashboardHeader eyebrow="Personal workspace" title={`Today, ${session.name}`} description="Your attendance and work for today." />
      {error ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><span>{error}</span><button type="button" onClick={() => void loadDashboard()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 shadow-sm hover:bg-amber-100">Retry</button></div> : null}
      {notice ? <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}

      {returnedTasks.length > 0 ? <section className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-semibold text-amber-950">Needs Attention</h2><p className="mt-1 text-sm text-amber-900">Tasks returned for changes:</p><ul className="mt-2 space-y-1">{returnedTasks.map((task) => <li key={task.id}><Link href={`/dashboard/tasks?task=${task.id}`} className="text-sm font-semibold text-amber-950 underline focus-visible:outline focus-visible:outline-2">{taskTitle(task)}</Link></li>)}</ul></section> : null}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(300px,2fr)]">
        <div className={employeeCheckInDue ? 'order-2 space-y-6 lg:order-1' : 'order-1 space-y-6 lg:order-1'}>
        <Panel compact title="My Tasks" description="In-progress and due work first." action={<Link href="/dashboard/tasks" className="text-xs font-semibold text-slate-700 underline focus-visible:outline focus-visible:outline-2">View All Tasks</Link>}>
          <div className="space-y-2">
            {priorityTasks.length === 0 ? <EmptyState title="No open tasks" description="New assigned tasks will appear here once your manager assigns them." /> : priorityTasks.slice(0, 3).map((task) => (
              <div key={task.id} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link href={`/dashboard/tasks?task=${task.id}`} className="text-xs font-semibold text-slate-900 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2">{taskTitle(task)}</Link>
                    <p className="mt-0.5 text-xs text-slate-600">{task.projectRef?.projectName ?? task.project ?? 'Personal task'}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <PriorityBadge priority={task.priority} />
                      <span className="text-[11px] text-slate-500">Due {formatDate(task.dueDate)}</span>
                      <span className="text-[11px] text-slate-500">Tracked {formatHoursCompact(Number(task.actualHours ?? ((task.legacyTimerTotalSeconds ?? 0) / 3600)))}</span>
                      <StatusBadge status={task.status} />
                    </div>
                  </div>
                   <div className="flex flex-wrap items-center gap-2">{task.taskType !== 'SHOOT' && normalizeTaskStatus(task.status) === 'PENDING' ? <button type="button" onClick={() => void startTask(task)} disabled={taskBusy !== null} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{taskBusy === task.id ? 'Starting…' : 'Start'}</button> : null}{task.taskType !== 'SHOOT' && normalizeTaskStatus(task.status) === 'IN_PROGRESS' ? <><button type="button" onClick={() => void completeTask(task)} disabled={taskBusy !== null} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 disabled:opacity-50">{taskBusy === task.id ? 'Saving…' : 'Mark Done'}</button><button type="button" onClick={() => setSubmittingTaskId(task.id)} disabled={taskBusy !== null || (submittingTaskId !== null && submittingTaskId !== task.id)} className="rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 disabled:opacity-50">Send for Review</button></> : null}<TaskTimerSessionsCell taskId={task.id} estimateHours={task.estimatedHours} actualHours={task.actualHours} sessions={task.timerSessions} legacyTimerTotalSeconds={task.legacyTimerTotalSeconds} currentUserId={session.userId} canControl showStopLabel onTaskUpdated={handleTaskTimerUpdated} /></div>
                </div>
                {submittingTaskId === task.id ? <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); void sendForReview(task); }}><label className="block text-sm font-medium text-slate-700">Submission link<input type="url" required value={submissionLink} onChange={(event) => setSubmissionLink(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2" /></label><label className="block text-sm font-medium text-slate-700">Note<textarea value={submissionNote} onChange={(event) => setSubmissionNote(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2" /></label><div className="flex gap-2"><button disabled={taskBusy !== null} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{taskBusy === task.id ? 'Sending…' : 'Submit for review'}</button><button type="button" disabled={taskBusy !== null} onClick={() => { setSubmittingTaskId(null); setSubmissionLink(''); setSubmissionNote(''); }} className="rounded-lg border border-slate-400 px-3 py-2 text-sm font-semibold">Cancel</button></div></form> : null}
                {task.description ? <RichTextContent value={task.description} className="mt-3 line-clamp-2 text-sm text-slate-600" /> : null}
              </div>
            ))}
          </div>
        </Panel>
         <div className="mt-6"><WeeklyTimeCard tasks={priorityTasks} /></div>
        </div>

        <div className={employeeCheckInDue ? 'order-1 space-y-6 lg:order-2' : 'order-2 space-y-6 lg:order-2'}>
          <Panel title="My Attendance" description="Your status, shift, and attendance records.">
            <div className="space-y-4">
              {!hasAssignedShift ? <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Assign an active flexible or fixed shift before checking in.</div> : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Status</p><div className="mt-1"><StatusBadge status={attendance?.status ?? 'NOT_STARTED'} /></div></div>
                <div className="text-right text-sm text-slate-600"><p>Shift</p><p className="mt-1 font-semibold text-slate-900">{attendance?.shiftDetails ? `${attendance.shiftDetails.startTime ?? '--'} - ${attendance.shiftDetails.endTime ?? '--'} (${attendance.shiftDetails.type})` : 'Unassigned'}</p></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Check In</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900">{formatTime(attendance?.checkIn ?? null)}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Check Out</p>
                  <p className="mt-2 text-lg font-semibold text-slate-900">{formatTime(attendance?.checkOut ?? null)}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canCheckIn ? <button type="button" onClick={() => void handleAttendanceAction('check-in')} disabled={Boolean(actionBusy)} className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">{actionBusy === 'check-in' ? 'Checking in…' : 'Check In'}</button> : canCheckOut ? <button type="button" onClick={() => void handleAttendanceAction('check-out')} disabled={Boolean(actionBusy)} className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50">{actionBusy === 'check-out' ? 'Checking out…' : 'Check Out'}</button> : null}
                {canCheckIn && lastActiveTask ? <button type="button" onClick={() => void checkInAndResume()} disabled={Boolean(actionBusy)} className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-emerald-700 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">Check In &amp; Resume {taskTitle(lastActiveTask)}</button> : null}
                <ShootAttendanceButton
                  shootDuration={attendance?.shootDuration}
                  hasOfficeAttendance={Boolean(attendance?.checkIn)}
                  disabled={Boolean(actionBusy) || Boolean(attendance?.checkOut)}
                  onSaved={loadDashboard}
                  onError={setError}
                />
              </div>
              <div className="mt-4 min-w-0"><CalendarPage weekOnly /></div>
            </div>
          </Panel>

          <Panel title="Quick Actions" description="Jump straight into the employee pages you need most.">
            <div className="grid gap-3 sm:grid-cols-2">
              {quickActions.map((action) => (
                <Link key={action.href} href={action.href} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition hover:-translate-y-0.5 hover:border-orange-200 hover:shadow-md">
                  <p className="text-sm font-semibold text-slate-900">{action.title}</p>
                  <p className="mt-1 text-sm text-slate-500">{action.description}</p>
                </Link>
              ))}
            </div>
          </Panel>

          <Panel title="Monthly Attendance" description="Your running attendance summary for the current month.">
            <div className="grid gap-3 sm:grid-cols-2">
              <StatCard label="Working Days" value={String(attendanceSummary.data?.totalWorkingDays ?? 0)} />
              <StatCard label="Present Days" value={String(attendanceSummary.data?.presentDays ?? 0)} />
              <StatCard label="Late Count" value={String(attendanceSummary.data?.lateCount ?? 0)} />
              <StatCard label="Overtime" value={`${attendanceSummary.data?.overtimeHours ?? 0} hrs`} />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const auth = useAuthSession();
  const session: Session = {
    role: auth.role,
    userId: auth.user?.id ?? null,
    employeeId: auth.employeeId,
    name: auth.user?.name ?? 'User',
  };

  if (session.role === 'EMPLOYEE') return <EmployeeDashboard key={`${auth.user?.id}:${auth.organizationId}:${auth.activeBusinessUnitId}`} session={session} />;
  if (session.role === 'MANAGER') return <ManagerDashboard key={`${auth.user?.id}:${auth.organizationId}:${auth.activeBusinessUnitId}`} session={session} />;
  return <AdminDashboard session={session} />;
}
