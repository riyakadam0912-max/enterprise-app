'use client';

import { useEffect, useState } from 'react';
import { createTask } from '@/api/tasksApi';
import { getProjects, type Project } from '@/api/projectsApi';
import { apiClient } from '@/api/apiClient';
import { canAccessUsers, canManageProjects } from '@/utils/auth/permissions';
import { reportError } from '@/lib/error-handling';
import { useAuthSession } from '@/stores/auth-store';
import { dateTimeLocalToIso, getCurrentDateTimeLocalValue } from '@/utils/dateUtils';
import { RichTextEditor } from '@/components/forms/RichTextEditor';
import { uploadFile } from '@/api/filesApi';
import { AttendanceDateTimeInput } from '@/components/common/AttendanceDateTimeInput';

type CreateTaskDrawerProps = {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
  initialTaskType?: 'GENERAL' | 'SHOOT';
  initialProjectId?: number | null;
};

type AssignableUser = { id: number; name: string; role: string; managerId?: number | null };

const PRIORITIES = [
  { value: 'HIGH', label: 'High' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'LOW', label: 'Low' },
];
const STATUSES = ['PENDING', 'IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'REJECTED'];
const field = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100';

const buildEmptyForm = () => ({
  taskName: '',
  taskType: 'GENERAL',
  shootDate: '',
  shootEndDate: '',
  shootDayType: '',
  shootCrewUserIds: [] as string[],
  project: '',
  projectId: '',
  assignee: '',
  assignedToUserId: '',
  dueDate: getCurrentDateTimeLocalValue(),
  priority: '',
  status: '',
  estimatedHours: '',
  actualHours: '',
  notes: '',
  driveLink: '',
});

export default function CreateTaskDrawer({ open, onClose, onCreated, initialTaskType = 'GENERAL', initialProjectId = null }: CreateTaskDrawerProps) {
  const authSession = useAuthSession();
  const role = authSession.role;
  const currentUserId = authSession.user?.id ?? null;
  const [projects, setProjects] = useState<Project[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [form, setForm] = useState(buildEmptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [mediaError, setMediaError] = useState('');

  useEffect(() => {
    if (role !== 'EMPLOYEE' || currentUserId == null) return;
    setForm((previous) => previous.assignedToUserId
      ? previous
      : {
          ...previous,
          assignedToUserId: String(currentUserId),
          assignee: authSession.user?.name ?? '',
          shootCrewUserIds: [String(currentUserId)],
        });
  }, [authSession.user?.name, currentUserId, role]);

  useEffect(() => {
    if (!open) return;
    setForm((previous) => ({
      ...previous,
      taskType: initialTaskType,
      projectId: initialProjectId != null ? String(initialProjectId) : previous.projectId,
    }));

    async function loadOptions() {
      let loadedProjects: Project[] = [];
      try {
        loadedProjects = await getProjects();
        setProjects(loadedProjects);
      } catch (loadError) {
        reportError(loadError, 'Unable to load projects');
        setProjects([]);
      }

      if (initialProjectId != null) {
        const selected = loadedProjects.find((project) => project.id === initialProjectId);
        if (selected) {
          setForm((previous) => ({ ...previous, projectId: String(selected.id), project: selected.projectName }));
        }
      }

      if (!canManageProjects(role) && !canAccessUsers(role)) return;

      try {
        const users = await apiClient<AssignableUser[]>('/users/assignable');
        if (role === 'MANAGER' && currentUserId) {
          setAssignableUsers(users.filter((user) => user.role === 'EMPLOYEE' && user.managerId === currentUserId));
        } else {
          setAssignableUsers(users);
        }
      } catch (loadError) {
        reportError(loadError, 'Unable to load assignable users');
        setAssignableUsers([]);
      }
    }

    void loadOptions();
  }, [currentUserId, initialProjectId, initialTaskType, open, role]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose, open, saving]);

  function set(key: keyof ReturnType<typeof buildEmptyForm>, value: string) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function assignToMe() {
    if (currentUserId == null) return;
    setForm((previous) => ({
      ...previous,
      assignedToUserId: String(currentUserId),
      assignee: authSession.user?.name ?? '',
      shootCrewUserIds: [String(currentUserId)],
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.taskName.trim()) {
      setError('Task name is required.');
      return;
    }
    const shootAssigneeIds = form.taskType === 'SHOOT'
      ? form.shootCrewUserIds
      : (form.assignedToUserId ? [form.assignedToUserId] : []);
    if (shootAssigneeIds.length === 0) {
      setError('Choose who the task is assigned to or select Assign to me.');
      return;
    }
    if (
      form.taskType === 'SHOOT' &&
      (!form.shootDate || !form.shootEndDate)
    ) {
      setError('Choose both a shoot from date and to date.');
      return;
    }
    if (
      form.taskType === 'SHOOT' &&
      form.shootEndDate < form.shootDate
    ) {
      setError('Shoot to date cannot be before the from date.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const [primaryShootAssigneeId, ...additionalShootCrewIds] =
        shootAssigneeIds;
      const createdTask = await createTask({
        taskName: form.taskName.trim(),
        taskType: form.taskType === 'SHOOT' ? 'SHOOT' : 'GENERAL',
        ...(form.taskType === 'SHOOT' && {
          shootDate: form.shootDate,
          shootEndDate: form.shootEndDate,
          shootCrewUserIds: additionalShootCrewIds.map(Number),
        }),
        project: form.project.trim() || null,
        projectId: form.projectId ? Number(form.projectId) : undefined,
        assignee: form.assignee.trim() || null,
        assignedToUserId: form.taskType === 'SHOOT'
          ? Number(primaryShootAssigneeId)
          : (form.assignedToUserId ? Number(form.assignedToUserId) : undefined),
        dueDate: dateTimeLocalToIso(form.dueDate),
        priority: form.priority || null,
        status: form.status || 'PENDING',
        estimatedHours: form.estimatedHours ? Number.parseFloat(form.estimatedHours) : null,
        actualHours: form.actualHours ? Number.parseFloat(form.actualHours) : null,
        notes: form.notes.trim() || null,
        driveLink: form.driveLink.trim() || undefined,
      });
      for (const file of mediaFiles) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('module', 'tasks');
        formData.append('entityType', 'Task');
        formData.append('entityId', String(createdTask.id));
        formData.append('category', 'Notes Media');
        formData.append('isPublic', 'false');
        await uploadFile(formData);
      }
      setMediaFiles([]);
      setMediaError('');
      setForm(role === 'EMPLOYEE' && currentUserId != null
        ? { ...buildEmptyForm(), assignedToUserId: String(currentUserId), assignee: authSession.user?.name ?? '' }
        : buildEmptyForm());
      await onCreated();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create task. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Close create task drawer"
        onClick={onClose}
        disabled={saving}
        className="fixed inset-0 z-60 cursor-default bg-slate-950/20 disabled:cursor-wait"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-task-title"
        className="fixed inset-y-0 right-0 z-70 flex w-full max-w-xl flex-col bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Task details</p>
            <h2 id="create-task-title" className="mt-1 text-xl font-semibold text-slate-950">Create task</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-2xl leading-none text-slate-400 hover:text-slate-900 disabled:opacity-50"
            aria-label="Close create task drawer"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-6">
            {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>}

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Task name</span>
              <input autoFocus required className={field} value={form.taskName} onChange={(event) => set('taskName', event.target.value)} placeholder="Enter task name" />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Task type</span>
              <select
                className={field}
                value={form.taskType}
                onChange={(event) => set('taskType', event.target.value)}
              >
                <option value="GENERAL">Standard task</option>
                <option value="SHOOT">Shoot</option>
              </select>
            </label>

            {form.taskType === 'SHOOT' && (
              <section className="space-y-4 rounded-xl border border-orange-100 bg-orange-50/40 p-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Shoot details</h3>
                  <p className="mt-1 text-xs text-slate-500">Shoot attendance will be credited for every day in this range.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium text-slate-700">From date</span>
                    <input type="date" required className={field} value={form.shootDate} onChange={(event) => set('shootDate', event.target.value)} />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium text-slate-700">To date</span>
                    <input type="date" required min={form.shootDate || undefined} className={field} value={form.shootEndDate} onChange={(event) => set('shootEndDate', event.target.value)} />
                  </label>
                  <div className="sm:col-span-2 space-y-1.5">
                    <span className="text-sm font-medium text-slate-700">Day type <span className="font-normal text-slate-400">(optional)</span></span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => set('shootDayType', form.shootDayType === 'FULL_DAY' ? '' : 'FULL_DAY')} className={`flex-1 rounded-lg border px-3 py-2.5 text-sm font-medium ${form.shootDayType === 'FULL_DAY' ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>Full day</button>
                      <button type="button" onClick={() => set('shootDayType', form.shootDayType === 'HALF_DAY' ? '' : 'HALF_DAY')} className={`flex-1 rounded-lg border px-3 py-2.5 text-sm font-medium ${form.shootDayType === 'HALF_DAY' ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>Half day</button>
                    </div>
                  </div>
                </div>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-slate-700">Assign to <span className="text-rose-500">*</span></legend>
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                    {assignableUsers.length ? assignableUsers.map((user) => (
                      <label key={user.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm text-slate-700 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={form.shootCrewUserIds.includes(String(user.id))}
                          disabled={role === 'EMPLOYEE'}
                          onChange={(event) => setForm((previous) => {
                            const nextIds = event.target.checked
                              ? [...previous.shootCrewUserIds, String(user.id)]
                              : previous.shootCrewUserIds.filter((id) => id !== String(user.id));
                            const primary = nextIds[0]
                              ? assignableUsers.find((candidate) => String(candidate.id) === nextIds[0])
                              : undefined;
                            return {
                              ...previous,
                              assignedToUserId: nextIds[0] ?? '',
                              assignee: primary?.name ?? '',
                              shootCrewUserIds: nextIds,
                            };
                          })}
                          className="h-4 w-4 rounded border-slate-300 accent-orange-500"
                        />
                        <span className="min-w-0 flex-1 truncate">{user.name}</span>
                        <span className="text-xs text-slate-400">{user.role.replace('_', ' ')}</span>
                      </label>
                    )) : (
                      currentUserId != null && <p className="px-2 py-3 text-sm text-slate-500">Assigned to {authSession.user?.name ?? 'you'}.</p>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">{form.shootCrewUserIds.length} user{form.shootCrewUserIds.length === 1 ? '' : 's'} selected</p>
                </fieldset>
              </section>
            )}

            {form.taskType !== 'SHOOT' && (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Project <span className="font-normal text-slate-400">(optional)</span></span>
              <select
                aria-label="Project"
                className={field}
                value={form.projectId}
                onChange={(event) => {
                  const selected = projects.find((project) => String(project.id) === event.target.value);
                  setForm((previous) => ({ ...previous, projectId: event.target.value, project: selected?.projectName ?? '' }));
                }}
              >
                <option value="">Personal task (no project)</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.projectName}</option>)}
              </select>
            </label>
            )}

            {form.taskType !== 'SHOOT' && (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Assign to</span>
              <div className="flex gap-2">
                <select className={`${field} min-w-0 flex-1`} value={form.assignedToUserId} disabled={role === 'EMPLOYEE'} onChange={(event) => {
                  const selected = assignableUsers.find((user) => String(user.id) === event.target.value);
                  setForm((previous) => ({ ...previous, assignedToUserId: event.target.value, assignee: selected?.name ?? '' }));
                }}>
                  <option value="">Select person</option>
                  {assignableUsers.map((user) => <option key={user.id} value={user.id}>{user.name} ({user.role})</option>)}
                </select>
                <button type="button" onClick={assignToMe} disabled={currentUserId == null} className="shrink-0 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-700 transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-50">Assign to me</button>
              </div>
              {role === 'EMPLOYEE' && <span className="block text-xs text-slate-500">Employees can only assign tasks to themselves.</span>}
            </label>
            )}

            {form.taskType !== 'SHOOT' && (
            <>
            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <AttendanceDateTimeInput
                  id="create-task-due-date"
                  label="Due date and time"
                  value={form.dueDate}
                  disabled={saving}
                  onChange={(value) => set('dueDate', value)}
                />
                <button
                  type="button"
                  onClick={() => set('dueDate', getCurrentDateTimeLocalValue())}
                  disabled={saving}
                  className="h-10 rounded-xl border border-orange-200 bg-orange-50 px-3 text-xs font-semibold text-orange-700 transition hover:bg-orange-100 disabled:opacity-50 sm:mt-8"
                >
                  Now
                </button>
              </div>
              <p className="text-xs text-slate-500">Time uses your device&apos;s local timezone.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-700">Priority</span>
                <select className={field} value={form.priority} onChange={(event) => set('priority', event.target.value)}>
                  <option value="">Select priority</option>
                  {PRIORITIES.map((priority) => <option key={priority.value} value={priority.value}>{priority.label}</option>)}
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-700">Status</span>
                <select className={field} value={form.status} onChange={(event) => set('status', event.target.value)}>
                  <option value="">Default (Pending)</option>
                  {STATUSES.map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                </select>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-700">Estimated hours</span>
                <input type="number" min="0" step="0.01" className={field} value={form.estimatedHours} onChange={(event) => set('estimatedHours', event.target.value)} />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-700">Actual hours</span>
                <input type="number" min="0" step="0.01" className={field} value={form.actualHours} onChange={(event) => set('actualHours', event.target.value)} />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Google Drive link <span className="font-normal text-slate-400">(optional)</span></span>
              <input type="url" className={field} value={form.driveLink} onChange={(event) => set('driveLink', event.target.value)} placeholder="https://drive.google.com/..." />
            </label>

            <div className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">Notes</span>
              <RichTextEditor
                value={form.notes}
                onChange={(value) => set('notes', value)}
                placeholder="Add notes..."
                disabled={saving}
                mediaFiles={mediaFiles}
                mediaError={mediaError}
                onMediaChange={(files) => {
                  const valid = files.every((file) =>
                    (file.type.startsWith('image/') || file.type.startsWith('video/'))
                    && file.size <= 25 * 1024 * 1024,
                  );
                  if (!valid) {
                    setMediaError('Only images and videos up to 25 MB each can be attached.');
                    return;
                  }
                  setMediaError('');
                  setMediaFiles(files);
                }}
              />
            </div>
            </>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50">
              {saving ? 'Creating...' : 'Create task'}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
