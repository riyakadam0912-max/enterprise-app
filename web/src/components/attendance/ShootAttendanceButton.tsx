'use client';

import { useState } from 'react';
import { Camera, X } from 'lucide-react';
import { markShootAttendance } from '@/api/attendanceApi';

type ShootDuration = 'FULL_DAY' | 'HALF_DAY';

export function shootAttendanceLabel(
  duration: ShootDuration | null | undefined,
  hasOfficeAttendance: boolean,
) {
  if (duration === 'FULL_DAY') return 'Full-day Shoot';
  if (duration === 'HALF_DAY' && hasOfficeAttendance) {
    return 'Half-day Shoot + Present';
  }
  if (duration === 'HALF_DAY') return 'Half-day Shoot';
  return 'Shoot Day';
}

export default function ShootAttendanceButton({
  shootDuration,
  hasOfficeAttendance,
  disabled = false,
  onSaved,
  onError,
}: {
  shootDuration?: ShootDuration | null;
  hasOfficeAttendance: boolean;
  disabled?: boolean;
  onSaved: () => void | Promise<void>;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState<ShootDuration>(shootDuration ?? 'FULL_DAY');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await markShootAttendance({ duration, note: note.trim() || undefined });
      setOpen(false);
      await onSaved();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Unable to mark shoot attendance.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled || saving}
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Camera className="h-4 w-4" />
        {shootDuration
          ? shootAttendanceLabel(shootDuration, hasOfficeAttendance)
          : 'Shoot Attendance'}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="shoot-attendance-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="shoot-attendance-title" className="text-lg font-semibold text-slate-900">Mark shoot attendance</h2>
                <p className="mt-1 text-sm text-slate-600">Choose the shoot credit for today. You can still check in for office work after a half-day shoot.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} disabled={saving} className="text-slate-500 hover:text-slate-800"><X className="h-5 w-5" /></button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              {(['FULL_DAY', 'HALF_DAY'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDuration(value)}
                  className={`rounded-xl border p-4 text-left ${duration === value ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-200' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  <span className="block font-semibold text-slate-900">{value === 'FULL_DAY' ? 'Full-day shoot' : 'Half-day shoot'}</span>
                  <span className="mt-1 block text-xs text-slate-600">{value === 'FULL_DAY' ? 'Marks the day present' : 'Can combine with office check-in/out'}</span>
                </button>
              ))}
            </div>

            <label className="mt-5 block text-sm font-medium text-slate-700">
              Shoot details (optional)
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} placeholder="Client, location, or reference" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200" />
            </label>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setOpen(false)} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
              <button type="button" onClick={submit} disabled={saving} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:bg-orange-300">{saving ? 'Saving...' : 'Confirm shoot'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
