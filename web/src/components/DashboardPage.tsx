'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardStats, getDashboardStats } from '@/api/dashboardApi';
import { checkIn, checkOut, getMyAttendanceSnapshot, getTodayAttendance, type MyAttendanceResponse, type TodayAttendanceResponse } from '@/api/attendanceApi';
import { getEmployee, getEmployees, type Employee } from '@/api/employeesApi';
import { getLeaveRequests, hrApproveLeaveRequest, managerApproveLeaveRequest, rejectLeaveRequest, type LeaveRequest } from '@/api/leaveRequestsApi';
import { getTask, getTasks, submitTaskWork, updateTaskStatus, updateTaskTimer, type Task } from '@/api/tasksApi';
import { createTimesheet, getTimesheetsReport, submitTimesheet, type TimesheetRow } from '@/api/timesheetsApi';
import { formatInrCurrency } from '@/utils/formatCurrency';
import { formatHoursDuration } from '@/lib/time-format';
import { useAnalyticsSummary } from '@/hooks/useAnalyticsSummary';
import { useAttendanceSummary, useTodayAttendance } from '@/hooks/useAttendance';
import { useAuthSession } from '@/stores/auth-store';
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

function Panel({ title, description, children, action }: { title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_16px_45px_-28px_rgba(15,23,42,0.35)]">
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">Overview</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
          {description ? <p className="mt-1 text-sm text-slate-500">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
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

function DashboardHeader({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <header className="mb-6 flex flex-col gap-1">
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">{eyebrow}</p>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-950">{title}</h1>
      <p className="text-sm text-slate-500">{description}</p>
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

function TodayTimesheets({ tasks }: { tasks: Task[] }) {
  const bounds = useMemo(weekBounds, []);
  const [rows, setRows] = useState<TimesheetRow[]>([]);
  const [taskId, setTaskId] = useState<number | ''>('');
  const [hours, setHours] = useState('');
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
    const parsedHours = Number(hours);
    if (!task || !Number.isFinite(parsedHours) || parsedHours <= 0) {
      setError('Choose a task and enter a duration greater than zero.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await createTimesheet({ task: taskTitle(task), taskId: task.id, project: task.projectRef?.projectName ?? task.project, projectId: task.projectId, date, hours: parsedHours, notes: notes.trim() || null });
      setTaskId('');
      setHours('');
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
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-2xl font-semibold text-slate-950">{totalHours.toFixed(2)}h</p><button type="button" onClick={() => void submitWeek()} disabled={busy || draftRows.length === 0} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit Week'}</button></div>
    {message ? <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}
    <form onSubmit={addTime} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_150px_auto]"><select aria-label="Task for time entry" value={taskId} onChange={(event) => setTaskId(event.target.value ? Number(event.target.value) : '')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">Choose task</option>{tasks.map((task) => <option key={task.id} value={task.id}>{taskTitle(task)}</option>)}</select><input aria-label="Hours" type="number" min="0.01" step="0.25" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="Hours" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" /><input aria-label="Time date" type="date" value={date} min={bounds.from} max={bounds.to} onChange={(event) => setDate(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" /><button type="submit" disabled={busy} className="rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50">Log Time</button><input aria-label="Time note" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note" className="sm:col-span-4 rounded-lg border border-slate-300 px-3 py-2 text-sm" /></form>
  </Panel>;
}

function AdminDashboard({ session }: { session: Session }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveBusy, setLeaveBusy] = useState<number | null>(null);
  const [leaveNotice, setLeaveNotice] = useState<string | null>(null);
  const todayAttendance = useTodayAttendance();
  const analyticsSummary = useAnalyticsSummary();
  const isHr = session.role === 'HR';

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
  }, []);

  const actionableLeaves = useMemo(
    () => leaveRequests.filter((request) => (isHr ? request.status === 'PENDING_HR' : request.status === 'PENDING_MANAGER')).slice(0, 6),
    [isHr, leaveRequests],
  );

  const decideLeave = useCallback(async (request: LeaveRequest, decision: 'approve' | 'reject') => {
    setLeaveBusy(request.id);
    setLeaveNotice(null);
    try {
      if (decision === 'approve') {
        await (isHr ? hrApproveLeaveRequest(request.id) : managerApproveLeaveRequest(request.id));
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
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => <CardSkeleton key={index} />)}
        </div>
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="h-4 w-56 rounded bg-slate-200" />
          <div className="mt-3 h-3 w-96 rounded bg-slate-100" />
        </div>
        <div className="mt-6">
          <DashboardChartsSkeleton />
        </div>
      </div>
    );
  }

  const kpis = [
    { label: 'Total Employees', value: statsError ? '—' : String(stats?.totalEmployees ?? 0) },
    { label: 'Total Deals', value: statsError ? '—' : String(stats?.totalDeals ?? 0) },
    { label: 'Pipeline Value', value: statsError ? '—' : formatInrCurrency(stats?.pipelineValue ?? 0) },
    { label: 'Revenue', value: statsError ? '—' : formatInrCurrency(stats?.totalRevenue ?? 0) },
  ];

  const todayRows = todayAttendance.data?.rows ?? [];
  const summary = todayAttendance.data?.summary;

  return (
    <div className="min-h-full bg-slate-50 p-4 sm:p-6">
      <DashboardHeader eyebrow="Workspace" title="Organization overview" description="A calm snapshot of people, attendance, revenue, and operational follow-up." />
      {statsError ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>Could not load live stats: {statsError}</span><button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-100">Retry</button></div> : null}
      {leaveNotice ? <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{leaveNotice}</div> : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {kpis.map((card) => <StatCard key={card.label} label={card.label} value={card.value} />)}
      </div>

      {actionableLeaves.length > 0 ? <div className="mt-6"><Panel title={isHr ? 'HR Leave Requests' : 'Needs My Decision'} description="Review the request details before making a decision." action={<Link href="/dashboard/leave" className="text-sm font-semibold text-slate-700 underline focus-visible:outline focus-visible:outline-2">Open leave</Link>}>
        <div className="space-y-3">{actionableLeaves.map((request) => <div key={request.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div>
            <p className="text-sm font-semibold text-slate-900">{request.employee?.name ?? 'Employee'}</p>
            <p className="mt-1 text-sm text-slate-600">{formatDate(request.startDate)} – {formatDate(request.endDate)} · {request.leaveType.replaceAll('_', ' ')}</p>
            {request.reason ? <p className="mt-2 text-sm text-slate-500">{request.reason}</p> : null}
          </div><div className="flex shrink-0 gap-2"><button type="button" disabled={leaveBusy !== null} onClick={() => void decideLeave(request, 'approve')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{leaveBusy === request.id ? 'Saving…' : 'Approve'}</button><button type="button" disabled={leaveBusy !== null} onClick={() => void decideLeave(request, 'reject')} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Reject</button></div></div>
        </div>)}</div>
      </Panel></div> : null}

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

      <div className="mt-4"><CalendarPage compact /></div>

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

function ManagerDashboard({ session }: { session: Session }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<TodayAttendanceResponse | null>(null);
  const [personalAttendance, setPersonalAttendance] = useState<MyAttendanceResponse | null>(null);
  const [actionBusy, setActionBusy] = useState<'check-in' | 'check-out' | null>(null);
  const [leaveBusy, setLeaveBusy] = useState<number | null>(null);
  const [leaveNotice, setLeaveNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [statsResult, tasksResult, employeesResult, leavesResult, attendanceResult, personalAttendanceResult] = await Promise.allSettled([
      getDashboardStats(),
      getTasks(),
      getEmployees(),
      getLeaveRequests(),
      getTodayAttendance(),
      getMyAttendanceSnapshot(),
    ]);

    let nextError: string | null = null;
    if (statsResult.status === 'fulfilled') setStats(statsResult.value); else nextError = nextError ?? 'Failed to load manager stats';
    if (tasksResult.status === 'fulfilled') setTasks(tasksResult.value); else nextError = nextError ?? 'Failed to load task list';
    if (employeesResult.status === 'fulfilled') setEmployees(employeesResult.value); else nextError = nextError ?? 'Failed to load employee list';
    if (leavesResult.status === 'fulfilled') setLeaveRequests(leavesResult.value); else nextError = nextError ?? 'Failed to load leave requests';
    if (attendanceResult.status === 'fulfilled') setTodayAttendance(attendanceResult.value); else nextError = nextError ?? 'Failed to load today attendance';
    if (personalAttendanceResult.status === 'fulfilled') setPersonalAttendance(personalAttendanceResult.value);

    setError(nextError);
    setLoading(false);
  }, []);

  useEffect(() => {
    queueMicrotask(() => void loadDashboard());
  }, [loadDashboard]);

  const reviewQueue = useMemo(() => sortByDueDate(tasks).filter((task) => normalizeTaskStatus(task.status) === 'SUBMITTED').slice(0, 6), [tasks]);
  const activeTasks = useMemo(() => tasks.filter(isTaskActive).length, [tasks]);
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
  const activeEmployees = useMemo(() => employees.filter((employee) => (employee.status ?? 'ACTIVE').toUpperCase() !== 'INACTIVE').length, [employees]);
  const pendingLeaves = useMemo(() => leaveRequests.filter((request) => request.status === 'PENDING_MANAGER' || request.status === 'PENDING_HR').length, [leaveRequests]);
  const todayRows = useMemo(() => todayAttendance?.rows ?? [], [todayAttendance?.rows]);
  const todaySummary = todayAttendance?.summary;
  const teamTodayGroups = useMemo(() => [
    { label: 'Checked in', rows: todayRows.filter((row) => ['PRESENT', 'LATE', 'HALF_DAY'].includes(String(row.status).toUpperCase())) },
    { label: 'On approved leave', rows: todayRows.filter((row) => String(row.status).toUpperCase() === 'LEAVE') },
    { label: 'Awaiting check-in', rows: todayRows.filter((row) => ['ABSENT', 'NOT_CHECKED_IN'].includes(String(row.status).toUpperCase())) },
  ], [todayRows]);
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
    return <div className="min-h-full bg-slate-50 p-4 sm:p-6"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, index) => <CardSkeleton key={index} />)}</div></div>;
  }

  return (
    <div className="min-h-full bg-slate-50 p-4 sm:p-6">
      <DashboardHeader eyebrow="Team workspace" title="Manager overview" description="Keep reviews, attendance exceptions, and approvals moving." />
      {error ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><span>{error}</span><button type="button" onClick={() => void loadDashboard()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 shadow-sm hover:bg-amber-100">Retry</button></div> : null}

      {canCheckIn ? <section aria-label="Today's attendance" className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div><h2 className="text-lg font-semibold text-slate-950">Today&apos;s attendance</h2><p className="mt-1 text-sm text-slate-600">Not checked in yet</p></div><button type="button" onClick={() => void handleAttendanceAction('check-in')} disabled={Boolean(actionBusy)} className="rounded-xl bg-emerald-700 px-6 py-3 font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{actionBusy === 'check-in' ? 'Checking in…' : 'Check In'}</button></section> : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active Team" value={String(activeEmployees)} hint={`${employees.length} employee records`} />
        <StatCard label="Needs Review" value={String(reviewQueue.length)} hint={`${activeTasks} active tasks`} />
        <StatCard label="Pending Leaves" value={String(pendingLeaves)} hint="Manager / HR approvals" />
        <StatCard label="Present Today" value={String(todaySummary?.present ?? stats?.hr?.attendanceToday?.present ?? 0)} hint="Checked in now" />
      </div>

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

  return (
    <div className="min-h-full bg-slate-50 p-4 sm:p-6">
      <DashboardHeader eyebrow="Personal workspace" title={`Today, ${session.name}`} description="Your attendance and work for today." />
      {error ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><span>{error}</span><button type="button" onClick={() => void loadDashboard()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 shadow-sm hover:bg-amber-100">Retry</button></div> : null}
      {notice ? <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}

      <section aria-label="Today's attendance" className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h2 className="text-lg font-semibold text-slate-950">Today&apos;s attendance</h2><p className="mt-1 text-sm text-slate-600">{attendance?.checkIn ? `Checked in at ${formatTime(attendance.checkIn)}${attendance.checkOut ? ` · Checked out at ${formatTime(attendance.checkOut)}` : ''}` : attendance?.isShootDay ? 'Shoot attendance recorded' : 'Not checked in yet'}</p>{!hasAssignedShift ? <p className="mt-1 text-sm text-amber-800">An active shift is required before checking in. Contact your administrator if your shift is missing.</p> : null}</div>
        {canCheckIn ? <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void handleAttendanceAction('check-in')} disabled={Boolean(actionBusy)} className="rounded-xl bg-emerald-700 px-6 py-3 font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50">{actionBusy === 'check-in' ? 'Checking in…' : 'Check In'}</button>{lastActiveTask ? <button type="button" onClick={() => void checkInAndResume()} disabled={Boolean(actionBusy)} className="rounded-xl border border-emerald-700 bg-white px-5 py-3 font-semibold text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">Check In &amp; Resume {taskTitle(lastActiveTask)}</button> : null}</div> : canCheckOut ? <button type="button" onClick={() => void handleAttendanceAction('check-out')} disabled={Boolean(actionBusy)} className="rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-50">{actionBusy === 'check-out' ? 'Checking out…' : 'Check Out'}</button> : null}
      </section>

      {returnedTasks.length > 0 ? <section className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-semibold text-amber-950">Needs Attention</h2><p className="mt-1 text-sm text-amber-900">Tasks returned for changes:</p><ul className="mt-2 space-y-1">{returnedTasks.map((task) => <li key={task.id}><Link href={`/dashboard/tasks?task=${task.id}`} className="text-sm font-semibold text-amber-950 underline focus-visible:outline focus-visible:outline-2">{taskTitle(task)}</Link></li>)}</ul></section> : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Panel title="My Tasks" description="In-progress and due work first." action={<Link href="/dashboard/tasks" className="text-sm font-semibold text-slate-700 underline focus-visible:outline focus-visible:outline-2">View All Tasks</Link>}>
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
            {priorityTasks.length === 0 ? <EmptyState title="No open tasks" description="New assigned tasks will appear here once your manager assigns them." /> : priorityTasks.slice(0, 6).map((task) => (
              <div key={task.id} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link href={`/dashboard/tasks?task=${task.id}`} className="text-sm font-semibold text-slate-900 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2">{taskTitle(task)}</Link>
                    <p className="mt-1 text-sm text-slate-600">{task.projectRef?.projectName ?? task.project ?? 'Personal task'}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <PriorityBadge priority={task.priority} />
                      <span className="text-xs text-slate-500">Due {formatDate(task.dueDate)}</span>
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
         <div className="mt-6"><TodayTimesheets tasks={priorityTasks} /></div>

        <div className="space-y-6">
          <Panel title="Attendance details" description="Your attendance and shift information.">
            <div className="space-y-4">
              {!hasAssignedShift ? <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Assign an active flexible or fixed shift before checking in.</div> : null}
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
              <ShootAttendanceButton
                shootDuration={attendance?.shootDuration}
                hasOfficeAttendance={Boolean(attendance?.checkIn)}
                disabled={Boolean(actionBusy) || Boolean(attendance?.checkOut)}
                onSaved={loadDashboard}
                onError={setError}
              />
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                Shift: {attendance?.shiftDetails ? `${attendance.shiftDetails.startTime ?? '--'} - ${attendance.shiftDetails.endTime ?? '--'} (${attendance.shiftDetails.type})` : 'Unassigned'}
              </div>
            </div>
          </Panel>

          <div className="mt-4"><div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-slate-950">Today&apos;s Calendar</h2><Link href="/dashboard/calendar" className="text-sm font-semibold text-slate-700 underline focus-visible:outline focus-visible:outline-2">Full calendar</Link></div><CalendarPage compact /></div>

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
