'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Filter, MapPin, Plus, Users, X } from 'lucide-react';
import { getEvents, type Event } from '@/api/eventsApi';
import { getLeaveRequests, type LeaveRequest } from '@/api/leaveRequestsApi';
import { getEmployees } from '@/api/employeesApi';
import { getTasks, type Task } from '@/api/tasksApi';
import { useAuthSession } from '@/stores/auth-store';

type EventType = 'SHOOT' | 'MEETING' | 'TASK' | 'LEAVE';
type CalendarEvent = { id: string; type: EventType; title: string; date: string; endDate?: string | null; time?: string | null; location?: string | null; owner?: string | null; ownerId?: number | null; status?: string | null; detail?: string | null; sourceHref?: string };
type Meeting = { id: string; title: string; date: string; time: string; location: string; attendees: string[] };
type CalendarView = 'month' | 'week';

const EVENT_STYLES: Record<EventType, { label: string; dot: string; border: string; soft: string }> = {
  SHOOT: { label: 'Shoot', dot: 'bg-[#c9795c]', border: 'border-[#e9b7a5]', soft: 'bg-[#fff5f0]' },
  MEETING: { label: 'Meeting', dot: 'bg-[#6f8f7b]', border: 'border-[#bfd2c5]', soft: 'bg-[#f3f8f4]' },
  TASK: { label: 'Deadline', dot: 'bg-[#c9a34e]', border: 'border-[#ead9a8]', soft: 'bg-[#fffaf0]' },
  LEAVE: { label: 'Approved leave', dot: 'bg-[#7c83c7]', border: 'border-[#c9ccef]', soft: 'bg-[#f5f5ff]' },
};

const pad = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const formatLongDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const eventIncludesDate = (event: CalendarEvent, value: string) => event.date === value || Boolean(event.endDate && value >= event.date && value <= event.endDate);
const sortEvents = (left: CalendarEvent, right: CalendarEvent) => `${left.date}${left.time ?? '99:99'}`.localeCompare(`${right.date}${right.time ?? '99:99'}`);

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
  const monday = new Date(date);
  monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return day;
  });
}

function taskEvent(task: Task): CalendarEvent | null {
  const date = task.taskType === 'SHOOT' ? task.shootDate : task.dueDate;
  if (!date) return null;
  return { id: `task-${task.id}`, type: task.taskType === 'SHOOT' ? 'SHOOT' : 'TASK', title: task.taskName ?? 'Untitled task', date: date.slice(0, 10), endDate: task.shootEndDate?.slice(0, 10), time: task.taskType === 'SHOOT' ? task.shootReportingTime : null, location: task.shootLocation, owner: task.assignedToUser?.name ?? task.assignee, ownerId: task.assignedToUser?.id ?? task.assignedToUserId ?? null, status: task.status, detail: task.projectRef?.projectName ?? task.project ?? null, sourceHref: `/dashboard/tasks?task=${task.id}` };
}

function leaveEvent(request: LeaveRequest): CalendarEvent {
  return { id: `leave-${request.id}`, type: 'LEAVE', title: `${request.employee?.name ?? 'Employee'} · ${request.leaveType.replaceAll('_', ' ')}`, date: request.startDate.slice(0, 10), endDate: request.endDate.slice(0, 10), owner: request.employee?.name ?? null, ownerId: request.employeeId ?? request.employee?.id ?? null, status: 'APPROVED', detail: request.reason || null, sourceHref: '/dashboard/leave' };
}

function meetingEvent(meeting: Meeting): CalendarEvent {
  return { id: meeting.id, type: 'MEETING', title: meeting.title, date: meeting.date, time: meeting.time, location: meeting.location, owner: meeting.attendees.join(', ') || 'Internal meeting', status: 'CONFIRMED', sourceHref: '/dashboard/events' };
}

function apiEvent(event: Event): CalendarEvent | null {
  if (!event.startDateTime) return null;
  const start = new Date(event.startDateTime);
  const end = event.endDateTime ? new Date(event.endDateTime) : null;
  return { id: `event-${event.id}`, type: 'MEETING', title: event.eventName, date: isoDate(start), endDate: end ? isoDate(end) : null, time: start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), location: event.location, owner: event.organizer, status: event.status, detail: event.eventType, sourceHref: `/dashboard/events/${event.id}/edit` };
}

function NewMeetingDialog({ initialDate, onClose, onCreated }: { initialDate: string; onClose: () => void; onCreated: (event: CalendarEvent) => void }) {
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState('09:00');
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!clientName.trim()) { setError('Add a client name to continue.'); return; }
    setBusy(true); setError('');
    try {
      const meeting: Meeting = { id: `meeting-${Date.now()}`, title: title.trim() || `Meeting · ${clientName.trim()}`, date, time, location: location.trim() || 'Not specified', attendees: [] };
      const existing = JSON.parse(window.localStorage.getItem('enterprise-calendar-meetings') ?? '[]') as Meeting[];
      window.localStorage.setItem('enterprise-calendar-meetings', JSON.stringify([...existing, meeting]));
      onCreated(meetingEvent(meeting));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not schedule this meeting.'); } finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true"><form onSubmit={submit} className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"><div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Add meeting</p><h2 className="mt-1 text-xl font-semibold text-slate-950">Schedule a meeting</h2></div><button type="button" onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="h-4 w-4" /></button></div><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="sm:col-span-2"><span className="text-xs font-semibold text-slate-600">Client name</span><input autoFocus value={clientName} onChange={(event) => setClientName(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label><span className="text-xs font-semibold text-slate-600">Date</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label><span className="text-xs font-semibold text-slate-600">Start time</span><input type="time" value={time} onChange={(event) => setTime(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label className="sm:col-span-2"><span className="text-xs font-semibold text-slate-600">Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional meeting title" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label><label className="sm:col-span-2"><span className="text-xs font-semibold text-slate-600">Location</span><input value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" /></label></div>{error ? <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}<div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600">Cancel</button><button disabled={busy} className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Schedule meeting'}</button></div></form></div>;
}

function EventCard({ event, onOpen }: { event: CalendarEvent; onOpen: (event: CalendarEvent) => void }) {
  const style = EVENT_STYLES[event.type];
  return <Link href={event.sourceHref ?? '#'} onClick={() => onOpen(event)} className={`block w-full rounded-xl border px-3 py-2.5 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${style.border} ${style.soft}`}><div className="flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-x-2"><h3 className="truncate text-sm font-semibold text-slate-900">{event.title}</h3><span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-slate-500">{style.label}</span></div><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600"><span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{event.time ?? 'All day'}</span>{event.location ? <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{event.location}</span> : null}{event.owner ? <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" />{event.owner}</span> : null}{event.status ? <span>{event.status}</span> : null}</div>{event.detail ? <p className="mt-1 truncate text-xs text-slate-500">{event.detail}</p> : null}</div></div></Link>;
}

function Agenda({ events, selectedDate, loading, onOpen }: { events: CalendarEvent[]; selectedDate: string; loading: boolean; onOpen: (event: CalendarEvent) => void }) {
  const dayEvents = events.filter((event) => eventIncludesDate(event, selectedDate)).sort((left, right) => (left.time ?? '99:99').localeCompare(right.time ?? '99:99'));
  const upcoming = events.filter((event) => event.date > selectedDate && !dayEvents.some((dayEvent) => dayEvent.id === event.id)).sort(sortEvents).slice(0, 3);
  return <div aria-live="polite"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Selected date</p><h2 className="mt-1 text-lg font-semibold text-slate-950">{formatLongDate(selectedDate)}</h2></div><CalendarDays className="h-5 w-5 text-slate-400" aria-hidden="true" /></div>{loading ? <div className="mt-4 space-y-2"><div className="h-16 animate-pulse rounded-xl bg-slate-100" /><div className="h-16 animate-pulse rounded-xl bg-slate-100" /></div> : <><div className="mt-4 space-y-2">{dayEvents.length === 0 ? <p className="rounded-xl border border-dashed border-slate-200 px-3 py-5 text-sm text-slate-500">Nothing scheduled for this day</p> : dayEvents.map((event) => <EventCard key={event.id} event={event} onOpen={onOpen} />)}</div><div className="mt-6 border-t border-slate-200 pt-4"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Next up</p><div className="mt-2 space-y-2">{upcoming.length === 0 ? <p className="text-sm text-slate-500">No upcoming items in this scope.</p> : upcoming.map((event) => <EventCard key={event.id} event={event} onOpen={onOpen} />)}</div></div></>}</div>;
}

export default function CalendarPage({ compact = false, weekOnly = false }: { compact?: boolean; weekOnly?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const session = useAuthSession();
  const today = isoDate(new Date());
  const queryDate = searchParams.get('date');
  const [month, setMonth] = useState(startOfMonth(queryDate ? new Date(`${queryDate}T12:00:00`) : new Date()));
  const [selectedDate, setSelectedDate] = useState(queryDate ?? today);
  const [view, setView] = useState<CalendarView>(weekOnly ? 'week' : 'month');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: number; name: string; role?: string }>>([]);
  const [scope, setScope] = useState('mine');
  const [typeFilter, setTypeFilter] = useState<'ALL' | EventType>('ALL');
  const [filterOpen, setFilterOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [loadedFilter, setLoadedFilter] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canFilterPeople = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'HR'].includes(session?.role ?? '');
  const canRequestLeave = ['EMPLOYEE', 'MANAGER', 'ADMIN', 'HR'].includes(session?.role ?? '');
  const canSchedule = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'HR'].includes(session?.role ?? '');
  const loadFilter = canFilterPeople ? 'with-people' : 'without-people';
  const loading = loadedFilter !== loadFilter;

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      setError(null);
    });
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setError(null);
      try {
        const [tasksResult, leaveResult, eventsResult, peopleResult] = await Promise.allSettled([getTasks(), getLeaveRequests(), getEvents(), canFilterPeople ? getEmployees() : Promise.resolve([])]);
        if (!active) return;
        const failures = [tasksResult, leaveResult, eventsResult, peopleResult].filter((result) => result.status === 'rejected');
        if (failures.length > 0) setError('Some calendar sources could not be loaded.');
        let localMeetings: Meeting[] = [];
        try { localMeetings = JSON.parse(window.localStorage.getItem('enterprise-calendar-meetings') ?? '[]') as Meeting[]; } catch { localMeetings = []; }
        const tasks = tasksResult.status === 'fulfilled' ? tasksResult.value : [];
        const leaveRequests = leaveResult.status === 'fulfilled' ? leaveResult.value : [];
        const apiEvents = eventsResult.status === 'fulfilled' ? eventsResult.value : [];
        const people = peopleResult.status === 'fulfilled' ? peopleResult.value : [];
        const nextEvents = (tasks as Task[]).map(taskEvent).filter((event): event is CalendarEvent => Boolean(event));
        nextEvents.push(...(leaveRequests as LeaveRequest[]).filter((request) => request.status === 'APPROVED').map(leaveEvent));
        nextEvents.push(...(apiEvents as Event[]).map(apiEvent).filter((event): event is CalendarEvent => Boolean(event)));
        nextEvents.push(...localMeetings.map(meetingEvent));
        setEvents(nextEvents);
        setEmployees((people as Array<{ id: number; name: string; role?: string }>).map((person) => ({ id: person.id, name: person.name, role: person.role })));
      } finally {
        if (active) setLoadedFilter(loadFilter);
      }
    })();
    return () => { active = false; };
  }, [canFilterPeople, loadFilter]);

  const visibleEvents = useMemo(() => events.filter((event) => {
    if (typeFilter !== 'ALL' && event.type !== typeFilter) return false;
    if (scope === 'all') return true;
    if (scope === 'mine') return event.owner == null || event.ownerId === session?.user?.id || event.owner === session?.user?.name;
    return event.owner === employees.find((employee) => String(employee.id) === scope)?.name;
  }), [employees, events, scope, session?.user?.id, session?.user?.name, typeFilter]);
  const days = buildMonthDays(month);
  const weekDays = buildWeekDays(selectedDate);
  const monthLabel = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const rangeLabel = view === 'month' ? monthLabel : `${weekDays[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${weekDays[6].toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const addTaskUrl = `/dashboard/tasks?create=task&date=${selectedDate}`;
  const addShootUrl = `/dashboard/tasks?create=shoot&date=${selectedDate}`;
  const leaveUrl = `/dashboard/leave?create=1&startDate=${selectedDate}&endDate=${selectedDate}`;

  function selectDate(value: string) { setSelectedDate(value); setMonth(startOfMonth(new Date(`${value}T12:00:00`))); if (pathname === '/dashboard/calendar') router.replace(`${pathname}?date=${value}`, { scroll: false }); }
  function shiftPeriod(offset: number) { if (view === 'month') setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1)); else { const next = new Date(`${selectedDate}T12:00:00`); next.setDate(next.getDate() + offset * 7); selectDate(isoDate(next)); } }
  function goToday() { selectDate(today); }
  function openEvent(event: CalendarEvent) { if (event.sourceHref) router.push(event.sourceHref); }
  function handleMeetingCreated(event: CalendarEvent) { setEvents((current) => [...current, event]); selectDate(event.date); setDialog(false); }

  const filterMenu = <div className="relative"><button type="button" onClick={() => setFilterOpen((open) => !open)} aria-expanded={filterOpen} aria-controls="calendar-event-filters" aria-label="Filter calendar events" title="Filter calendar events" className={`inline-flex items-center justify-center rounded-xl border p-2.5 ${typeFilter === 'ALL' ? 'border-slate-200 bg-white text-slate-600' : 'border-slate-900 bg-slate-900 text-white'}`}><Filter className="h-4 w-4" aria-hidden="true" /></button>{filterOpen ? <div id="calendar-event-filters" className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-2 shadow-xl" role="group" aria-label="Event type filters">{(['ALL', 'SHOOT', 'MEETING', 'TASK', 'LEAVE'] as const).map((type) => <button type="button" key={type} onClick={() => { setTypeFilter(type); setFilterOpen(false); }} aria-pressed={typeFilter === type} className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold ${typeFilter === type ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{type === 'ALL' ? 'All types' : EVENT_STYLES[type].label}</button>)}</div> : null}</div>;
  const addMenu = <>{filterMenu}<details className="relative"><summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add</summary><div className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"><Link href={addShootUrl} className="block rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">New shoot</Link><Link href={addTaskUrl} className="block rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">New task</Link>{canSchedule ? <button type="button" onClick={() => setDialog(true)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50">New meeting</button> : null}{canRequestLeave ? <Link href={leaveUrl} className="block rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Request leave</Link> : null}</div></details></>;

  if (compact) return <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" aria-label="This week calendar"><div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">This week</p><p className="mt-1 text-xs font-semibold text-slate-900">{formatLongDate(selectedDate)}</p></div><Link href={`/dashboard/calendar?date=${selectedDate}`} className="text-xs font-semibold text-slate-600 underline">Open Calendar</Link></div><div className="mt-3 grid grid-cols-7 gap-1">{weekDays.map((day) => { const value = isoDate(day); const isSelected = value === selectedDate; const isToday = value === today; const hasEvents = visibleEvents.some((event) => eventIncludesDate(event, value)); return <button type="button" key={value} onClick={() => selectDate(value)} aria-label={formatLongDate(value)} aria-pressed={isSelected} className={`relative flex min-w-0 flex-col items-center rounded-lg px-1 py-2 text-xs ${isSelected ? 'bg-slate-950 text-white' : isToday ? 'bg-slate-100 text-slate-950' : 'text-slate-600 hover:bg-slate-50'}`}><span className="text-[10px] uppercase">{day.toLocaleDateString('en-GB', { weekday: 'short' })}</span><span className="mt-1 text-sm font-semibold">{day.getDate()}</span>{hasEvents ? <span className={`absolute bottom-1 h-1 w-1 rounded-full ${isSelected ? 'bg-white' : 'bg-[#c9795c]'}`} /> : null}</button>; })}</div><div className="mt-3 border-t border-slate-100 pt-3">{loading ? <p className="text-xs text-slate-500">Loading agenda…</p> : <Agenda events={visibleEvents} selectedDate={selectedDate} loading={false} onOpen={openEvent} />}</div></section>;

  return <div className="calendar-module min-h-full bg-[#f8f7f4] p-4 text-slate-900 sm:p-6 lg:p-8"><main className="mx-auto max-w-[1440px]"><header className="mb-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-[-0.04em] text-slate-950">Calendar</h1><p className="mt-1 text-sm text-slate-500">Today’s work, upcoming deadlines, shoots, meetings, and approved leave.</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => shiftPeriod(-1)} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50" aria-label={`Previous ${view}`}><ChevronLeft className="h-4 w-4" /></button><span className="min-w-40 text-center text-sm font-semibold text-slate-900">{rangeLabel}</span><button type="button" onClick={() => shiftPeriod(1)} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50" aria-label={`Next ${view}`}><ChevronRight className="h-4 w-4" /></button><button type="button" onClick={goToday} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Today</button>{addMenu}</div></div></header><div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3"><div className="flex rounded-xl bg-slate-100 p-1"><button type="button" onClick={() => setView('month')} aria-pressed={view === 'month'} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${view === 'month' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Month</button><button type="button" onClick={() => setView('week')} aria-pressed={view === 'week'} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${view === 'week' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Week</button></div><label className="sr-only" htmlFor="calendar-scope">Calendar scope</label><select id="calendar-scope" value={scope} onChange={(event) => setScope(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600"><option value="mine">My calendar</option><option value="all">Everyone</option>{canFilterPeople ? employees.map((employee) => <option key={employee.id} value={String(employee.id)}>{employee.name}{employee.role ? ` · ${employee.role}` : ''}</option>) : null}</select><div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Event type filters">{(['ALL', 'SHOOT', 'MEETING', 'TASK', 'LEAVE'] as const).map((type) => <button type="button" key={type} onClick={() => setTypeFilter(type)} aria-pressed={typeFilter === type} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${typeFilter === type ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>{type === 'ALL' ? 'All types' : EVENT_STYLES[type].label}</button>)}</div></div>{error ? <div role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}<section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_20px_60px_-40px_rgba(15,23,42,.35)]"><div className="grid lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,.65fr)]"><div className="order-2 p-3 sm:p-5 lg:order-1">{view === 'week' ? <div className="grid grid-cols-7 gap-1">{weekDays.map((day) => { const value = isoDate(day); const selected = value === selectedDate; const isToday = value === today; const count = visibleEvents.filter((event) => eventIncludesDate(event, value)).length; return <button type="button" key={value} onClick={() => selectDate(value)} aria-label={`${formatLongDate(value)}${count ? `, ${count} events` : ''}`} aria-pressed={selected} className={`min-h-28 rounded-xl p-2 text-left ${selected ? 'bg-slate-950 text-white' : isToday ? 'bg-slate-100 text-slate-950' : 'bg-slate-50 text-slate-800 hover:bg-slate-100'}`}><span className="text-[10px] font-semibold uppercase">{day.toLocaleDateString('en-GB', { weekday: 'short' })}</span><span className="mt-2 block text-lg font-semibold">{day.getDate()}</span>{count ? <span className={`mt-4 inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${selected ? 'bg-white/15 text-white' : 'bg-white text-slate-600'}`}>{count} item{count === 1 ? '' : 's'}</span> : null}</button>; })}</div> : <><div className="grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <div key={day} className="pb-2">{day}</div>)}</div><div className="grid grid-cols-7 gap-1">{days.map((day, index) => { if (!day) return <div key={`empty-${index}`} className="min-h-16 sm:min-h-24" />; const value = isoDate(day); const dayEvents = visibleEvents.filter((event) => eventIncludesDate(event, value)); const selected = value === selectedDate; const isToday = value === today; return <button type="button" key={value} onClick={() => selectDate(value)} aria-label={`${formatLongDate(value)}${dayEvents.length ? `, ${dayEvents.length} events` : ''}`} aria-pressed={selected} className={`relative min-h-16 rounded-xl p-2 text-left transition sm:min-h-24 ${selected ? 'bg-slate-950 text-white shadow-md' : isToday ? 'bg-slate-100 text-slate-950' : 'text-slate-800 hover:bg-slate-50'}`}><span className={`text-xs font-semibold sm:text-sm ${selected ? 'text-white' : ''}`}>{day.getDate()}</span>{isToday ? <span className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${selected ? 'bg-white' : 'bg-slate-950'}`} aria-label="Today" /> : null}<div className="absolute bottom-2 left-2 flex gap-1">{dayEvents.slice(0, 3).map((event) => <span key={event.id} className={`h-1.5 w-1.5 rounded-full ${EVENT_STYLES[event.type].dot}`} title={EVENT_STYLES[event.type].label} />)}{dayEvents.length > 3 ? <span className={`text-[9px] font-bold ${selected ? 'text-white' : 'text-slate-500'}`}>+{dayEvents.length - 3}</span> : null}</div></button>; })}</div></>}</div><div className="order-1 border-b border-slate-200 bg-[#fcfcfb] p-4 sm:p-5 lg:order-2 lg:border-b-0 lg:border-l"><Agenda events={visibleEvents} selectedDate={selectedDate} loading={loading} onOpen={openEvent} /></div></div></section></main>{dialog ? <NewMeetingDialog initialDate={selectedDate} onClose={() => setDialog(false)} onCreated={handleMeetingCreated} /> : null}</div>;
}
