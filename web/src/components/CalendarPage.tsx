'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, Plus, Users, X } from 'lucide-react';
import { getTasks, type Task } from '@/api/tasksApi';
import { getLeaveRequests, type LeaveRequest } from '@/api/leaveRequestsApi';
import { getEmployees } from '@/api/employeesApi';
import { useAuthSession } from '@/stores/auth-store';

type EventType = 'SHOOT' | 'MEETING' | 'TASK' | 'LEAVE';
type CalendarEvent = { id: string; type: EventType; title: string; date: string; endDate?: string | null; time?: string | null; location?: string | null; owner?: string | null; status?: string | null; sourceHref?: string };
type Meeting = { id: string; title: string; date: string; time: string; location: string; attendees: string[] };

const EVENT_STYLES: Record<EventType, { label: string; dot: string; border: string; soft: string }> = {
  SHOOT: { label: 'Shoots', dot: 'bg-[#c9795c]', border: 'border-[#e9b7a5]', soft: 'bg-[#fff5f0]' },
  MEETING: { label: 'Meetings', dot: 'bg-[#6f8f7b]', border: 'border-[#bfd2c5]', soft: 'bg-[#f3f8f4]' },
  TASK: { label: 'Deadlines', dot: 'bg-[#c9a34e]', border: 'border-[#ead9a8]', soft: 'bg-[#fffaf0]' },
  LEAVE: { label: 'Approved leave', dot: 'bg-[#7c83c7]', border: 'border-[#c9ccef]', soft: 'bg-[#f5f5ff]' },
};

const pad = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const formatLongDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

function buildMonthDays(month: Date) {
  const first = startOfMonth(month);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, index) => {
    const day = index - offset + 1;
    return day > 0 && day <= days ? new Date(month.getFullYear(), month.getMonth(), day) : null;
  });
}

function buildWeekDays(value: string) {
  const date = new Date(`${value}T12:00:00`);
  const mondayOffset = (date.getDay() + 6) % 7;
  const monday = new Date(date);
  monday.setDate(date.getDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return day;
  });
}

function taskEvent(task: Task): CalendarEvent | null {
  const date = task.taskType === 'SHOOT' ? task.shootDate : task.dueDate;
  if (!date) return null;
  return { id: `task-${task.id}`, type: task.taskType === 'SHOOT' ? 'SHOOT' : 'TASK', title: task.taskName ?? 'Untitled task', date: date.slice(0, 10), endDate: task.shootEndDate?.slice(0, 10), time: task.taskType === 'SHOOT' ? task.shootReportingTime : null, location: task.shootLocation, owner: task.assignedToUser?.name ?? task.assignee, status: task.status, sourceHref: `/dashboard/tasks?task=${task.id}` };
}

function leaveEvent(request: LeaveRequest): CalendarEvent {
  return { id: `leave-${request.id}`, type: 'LEAVE', title: `${request.employee?.name ?? 'Employee'} · ${request.leaveType.replaceAll('_', ' ')}`, date: request.startDate.slice(0, 10), endDate: request.endDate.slice(0, 10), owner: request.employee?.name ?? null, status: 'APPROVED', sourceHref: '/dashboard/leave' };
}

function NewMeetingDialog({ initialDate, onClose, onCreated }: { initialDate: string; onClose: () => void; onCreated: (event: CalendarEvent) => void }) {
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState('09:00');
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!clientName.trim()) { setError('Add a client name to continue.'); return; }
    setBusy(true); setError('');
    try {
      const meeting: Meeting = { id: `meeting-${Date.now()}`, title: title.trim() || `Meeting · ${clientName.trim()}`, date, time, location: location.trim() || 'Not specified', attendees: [] };
      const existing = JSON.parse(window.localStorage.getItem('enterprise-calendar-meetings') ?? '[]') as Meeting[];
      window.localStorage.setItem('enterprise-calendar-meetings', JSON.stringify([...existing, meeting]));
      onCreated({ id: meeting.id, type: 'MEETING', title: meeting.title, date, time, location: meeting.location, owner: 'Internal meeting', status: 'CONFIRMED' });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not schedule this meeting.'); } finally { setBusy(false); }
  }

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true"><form onSubmit={submit} className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"><div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Add meeting</p><h2 className="mt-1 text-xl font-semibold text-slate-950">Schedule a meeting</h2></div><button type="button" onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="h-4 w-4" /></button></div><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="sm:col-span-2"><span className="text-xs font-semibold text-slate-600">Client name</span><input autoFocus value={clientName} onChange={(event) => setClientName(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label><span className="text-xs font-semibold text-slate-600">Date</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label><span className="text-xs font-semibold text-slate-600">Start time</span><input type="time" value={time} onChange={(event) => setTime(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label className="sm:col-span-2"><span className="text-xs font-semibold text-slate-600">Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional meeting title" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label className="sm:col-span-2"><span className="text-xs font-semibold text-slate-600">Location</span><input value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label></div>{error ? <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}<div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600">Cancel</button><button disabled={busy} className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Schedule meeting'}</button></div></form></div>;
}

function Agenda({ events, selectedDate, loading }: { events: CalendarEvent[]; selectedDate: string; loading: boolean }) {
  const dayEvents = events.filter((event) => event.date === selectedDate || (event.endDate && selectedDate >= event.date && selectedDate <= event.endDate)).sort((left, right) => (left.time ?? '99:99').localeCompare(right.time ?? '99:99'));
  return <div aria-live="polite"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Selected date</p><h2 className="mt-1 text-lg font-semibold text-slate-950">{formatLongDate(selectedDate)}</h2></div><CalendarDays className="h-5 w-5 text-slate-400" /></div><div className="mt-4">{loading ? <div className="space-y-2"><div className="h-14 animate-pulse rounded-xl bg-slate-100" /><div className="h-14 animate-pulse rounded-xl bg-slate-100" /></div> : dayEvents.length === 0 ? <p className="text-sm text-slate-500">Nothing scheduled.</p> : <div className="space-y-2">{dayEvents.map((event) => <div key={event.id} className={`rounded-xl border px-3 py-2.5 ${EVENT_STYLES[event.type].border} ${EVENT_STYLES[event.type].soft}`}><div className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${EVENT_STYLES[event.type].dot}`} /><div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold text-slate-900">{event.title}</h3><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">{event.time ? <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{event.time}</span> : null}{event.location ? <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{event.location}</span> : null}{event.owner ? <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" />{event.owner}</span> : null}<span>{EVENT_STYLES[event.type].label.slice(0, -1)}</span></div>{event.sourceHref ? <Link href={event.sourceHref} className="mt-2 inline-block text-xs font-semibold text-slate-700 underline">Open source</Link> : null}</div></div></div>)}</div>}</div></div>;
}

export default function CalendarPage({ compact = false, weekOnly = false }: { compact?: boolean; weekOnly?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const session = useAuthSession();
  const queryDate = searchParams.get('date');
  const [month, setMonth] = useState(startOfMonth(queryDate ? new Date(`${queryDate}T12:00:00`) : new Date()));
  const [selectedDate, setSelectedDate] = useState(queryDate ?? isoDate(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: number; name: string; role?: string }>>([]);
  const [filter, setFilter] = useState('mine');
  const [typeFilter, setTypeFilter] = useState<'ALL' | EventType>('ALL');
  const [dialog, setDialog] = useState(false);
  const [loading, setLoading] = useState(true);

  const canFilterPeople = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'HR'].includes(session?.role ?? '');
  const canRequestLeave = ['EMPLOYEE', 'MANAGER', 'ADMIN', 'HR'].includes(session?.role ?? '');
  const canSchedule = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'HR'].includes(session?.role ?? '');

  useEffect(() => { let active = true; void Promise.all([getTasks(), getLeaveRequests(), canFilterPeople ? getEmployees() : Promise.resolve([])]).then(([tasks, leaveRequests, people]) => { if (!active) return; const taskEvents = (tasks as Task[]).map(taskEvent).filter((event): event is CalendarEvent => Boolean(event)); const approvedLeave = (leaveRequests as LeaveRequest[]).filter((request) => request.status === 'APPROVED').map(leaveEvent); let meetings: Meeting[] = []; try { meetings = JSON.parse(window.localStorage.getItem('enterprise-calendar-meetings') ?? '[]') as Meeting[]; } catch { meetings = []; } const meetingEvents = meetings.map((meeting) => ({ id: meeting.id, type: 'MEETING' as const, title: meeting.title, date: meeting.date, time: meeting.time, location: meeting.location, owner: meeting.attendees.join(', ') || 'Internal meeting', status: 'CONFIRMED' })); setEvents([...taskEvents, ...approvedLeave, ...meetingEvents]); setEmployees((people as Array<{ id: number; name: string; role?: string }>).map((person) => ({ id: person.id, name: person.name, role: person.role }))); }).catch(() => { if (active) setEvents([]); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [canFilterPeople]);

  const visibleEvents = useMemo(() => events.filter((event) => { if (typeFilter !== 'ALL' && event.type !== typeFilter) return false; if (filter === 'all' || filter === 'mine') return true; return event.owner === employees.find((employee) => String(employee.id) === filter)?.name; }), [employees, events, filter, typeFilter]);
  const days = buildMonthDays(month);
  const weekDays = buildWeekDays(selectedDate);
  const today = isoDate(new Date());
  const monthLabel = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const selectedDateUrl = `/dashboard/calendar?date=${selectedDate}`;
  const addTaskUrl = `/dashboard/tasks?create=task&date=${selectedDate}`;
  const addShootUrl = `/dashboard/tasks?create=shoot&date=${selectedDate}`;
  const leaveUrl = `/dashboard/leave?create=1&startDate=${selectedDate}&endDate=${selectedDate}`;

  function selectDate(value: string) { setSelectedDate(value); if (pathname === '/dashboard/calendar') router.replace(`${pathname}?date=${value}`, { scroll: false }); }
  function changeMonth(offset: number) { setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1)); }
  function goToday() { const value = isoDate(new Date()); setMonth(startOfMonth(new Date())); selectDate(value); }
  function handleMeetingCreated(event: CalendarEvent) { setEvents((current) => [...current, event]); setSelectedDate(event.date); setMonth(startOfMonth(new Date(`${event.date}T12:00:00`))); setDialog(false); }

  const addMenu = <details className="relative"><summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Add</summary><div className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"><Link href={addShootUrl} className="block rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">New shoot</Link><Link href={addTaskUrl} className="block rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">New task</Link>{canSchedule ? <button type="button" onClick={() => setDialog(true)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50">New meeting</button> : null}{canRequestLeave ? <Link href={leaveUrl} className="block rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Request leave</Link> : null}</div></details>;

  if (weekOnly) {
    const weekEvents = visibleEvents.filter((event) => weekDays.some((day) => { const value = isoDate(day); return event.date === value || Boolean(event.endDate && value >= event.date && value <= event.endDate); }));
    const selectedEvents = weekEvents.filter((event) => event.date === selectedDate || Boolean(event.endDate && selectedDate >= event.date && selectedDate <= event.endDate)).sort((left, right) => (left.time ?? '99:99').localeCompare(right.time ?? '99:99'));
    return <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" aria-label="This week calendar"><div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">This week</p><p className="mt-1 text-xs font-semibold text-slate-900">{formatLongDate(selectedDate)}</p></div><Link href={`/dashboard/calendar?date=${selectedDate}`} className="text-xs font-semibold text-slate-600 underline">Open Calendar</Link></div><div className="mt-3 grid grid-cols-7 gap-1">{weekDays.map((day) => { const value = isoDate(day); const isSelected = value === selectedDate; const isToday = value === today; const hasEvents = visibleEvents.some((event) => event.date === value || Boolean(event.endDate && value >= event.date && value <= event.endDate)); return <button type="button" key={value} onClick={() => selectDate(value)} aria-label={formatLongDate(value)} aria-pressed={isSelected} className={`relative flex min-w-0 flex-col items-center rounded-lg px-1 py-2 text-xs ${isSelected ? 'bg-slate-950 text-white' : isToday ? 'bg-slate-100 text-slate-950' : 'text-slate-600 hover:bg-slate-50'}`}><span className="text-[10px] uppercase">{day.toLocaleDateString('en-GB', { weekday: 'short' })}</span><span className="mt-1 text-sm font-semibold">{day.getDate()}</span>{hasEvents ? <span className={`absolute bottom-1 h-1 w-1 rounded-full ${isSelected ? 'bg-white' : 'bg-[#c9795c]'}`} /> : null}</button>; })}</div><div className="mt-3 border-t border-slate-100 pt-3">{loading ? <p className="text-xs text-slate-500">Loading agenda…</p> : selectedEvents.length === 0 ? <p className="text-xs text-slate-500">Nothing scheduled.</p> : <div className="space-y-1.5">{selectedEvents.slice(0, 2).map((event) => <div key={event.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${EVENT_STYLES[event.type].dot}`} /><span className="shrink-0 text-[11px] font-semibold text-slate-500">{event.time ?? 'All day'}</span><span className="truncate text-xs font-semibold text-slate-800">{event.title}</span></div>)}{selectedEvents.length > 2 ? <Link href={`/dashboard/calendar?date=${selectedDate}`} className="inline-block pt-1 text-xs font-semibold text-slate-600 underline">+{selectedEvents.length - 2} more</Link> : null}</div>}</div></section>;
  }

  return <div className={`${compact ? 'calendar-widget-compact' : 'calendar-module'} bg-[#f8f7f4] text-slate-900 ${compact ? 'p-0' : 'p-4 sm:p-6 lg:p-8'}`}>
    {!compact ? <header className="mx-auto max-w-[1440px]"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-400">Workspace / Planning</p><h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-slate-950">Calendar</h1><p className="mt-1 text-sm text-slate-500">A clear view of shoots, meetings, deadlines, and approved leave.</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => changeMonth(-1)} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button><button type="button" onClick={() => goToday()} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Today</button><button type="button" onClick={() => changeMonth(1)} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600" aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>{addMenu}</div></div></header> : null}
    <main className={`${compact ? '' : 'mx-auto mt-5 max-w-[1440px]'}`}>
      {compact ? <div className="mb-3 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-2"><button type="button" onClick={() => changeMonth(-1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button><h2 className="min-w-32 text-center text-sm font-semibold text-slate-900">{monthLabel}</h2><button type="button" onClick={() => changeMonth(1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Next month"><ChevronRight className="h-4 w-4" /></button><button type="button" onClick={() => goToday()} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600">Today</button></div><div className="flex items-center gap-3"><div className="text-xs text-slate-500">{formatLongDate(selectedDate)}</div>{addMenu}<Link href={selectedDateUrl} className="text-xs font-semibold text-slate-700 underline">Full Calendar</Link></div></div> : null}
      {!compact ? <div className="mb-3 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => changeMonth(-1)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button><span className="min-w-36 text-center text-sm font-semibold text-slate-900">{monthLabel}</span><button type="button" onClick={() => changeMonth(1)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Next month"><ChevronRight className="h-4 w-4" /></button><button type="button" onClick={() => goToday()} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">Today</button><label className="sr-only" htmlFor="calendar-scope">Calendar scope</label><select id="calendar-scope" value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600"><option value="mine">My calendar</option><option value="all">Everyone</option>{canFilterPeople ? employees.map((employee) => <option key={employee.id} value={String(employee.id)}>{employee.name}{employee.role ? ` · ${employee.role}` : ''}</option>) : null}</select></div><div>{addMenu}</div></div> : null}
      <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl px-1 py-1">{(['ALL', 'SHOOT', 'MEETING', 'TASK', 'LEAVE'] as const).map((type) => <button type="button" key={type} onClick={() => setTypeFilter(type)} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${typeFilter === type ? 'bg-slate-200 text-slate-900' : 'text-slate-500 hover:bg-slate-100'}`}>{type === 'ALL' ? 'All types' : type === 'LEAVE' ? 'Leave' : EVENT_STYLES[type].label}</button>)}</div>
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_20px_60px_-40px_rgba(15,23,42,.35)]"><div className="grid lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,.65fr)]"><div className="p-3 sm:p-5"><div className="grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <div key={day} className="pb-2">{day}</div>)}</div><div className="grid grid-cols-7 gap-1">{days.map((day, index) => { if (!day) return <div key={`empty-${index}`} className="min-h-16 sm:min-h-24" />; const value = isoDate(day); const eventCount = visibleEvents.filter((event) => event.date === value || (event.endDate && value >= event.date && value <= event.endDate)).length; const selected = value === selectedDate; const isToday = value === today; return <button type="button" key={value} onClick={() => selectDate(value)} aria-label={`${formatLongDate(value)}${eventCount ? `, ${eventCount} events` : ''}`} aria-pressed={selected} className={`relative min-h-16 rounded-xl p-2 text-left transition sm:min-h-24 ${selected ? 'bg-slate-950 text-white shadow-md' : isToday ? 'bg-slate-100 text-slate-950' : 'text-slate-800 hover:bg-slate-50'}`}><span className={`text-xs font-semibold sm:text-sm ${selected ? 'text-white' : ''}`}>{day.getDate()}</span>{isToday ? <span className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${selected ? 'bg-white' : 'bg-slate-950'}`} /> : null}{eventCount > 0 ? <span className={`absolute bottom-2 left-2 h-1.5 w-1.5 rounded-full ${selected ? 'bg-white' : 'bg-[#c9795c]'}`} /> : null}{eventCount > 1 ? <span className={`absolute bottom-2 left-4 h-1.5 w-1.5 rounded-full ${selected ? 'bg-slate-300' : 'bg-[#c9a34e]'}`} /> : null}</button>; })}</div></div><div className="border-t border-slate-200 bg-[#fcfcfb] p-4 sm:p-5 lg:border-l lg:border-t-0"><Agenda events={visibleEvents} selectedDate={selectedDate} loading={loading} /></div></div></section>
    </main>
    {dialog ? <NewMeetingDialog initialDate={selectedDate} onClose={() => setDialog(false)} onCreated={handleMeetingCreated} /> : null}
  </div>;
}
