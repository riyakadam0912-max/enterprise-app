'use client';

import { canLoadPersonalAttendance } from '@/utils/auth/personal-attendance';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveOrganizationId, isSuperAdminSession, useAuthSession } from '@/stores/auth-store';
import { ApiError } from '@/api/apiClient';
import {
  AttendanceActionPayload,
  AttendanceFilters,
  AttendanceListResponse,
  AttendanceMonthlySummary,
  EmployeeAttendanceResponse,
  TodayAttendanceResponse,
  checkIn,
  checkOut,
  getAttendance,
  getAttendanceSummary,
  getEmployeeAttendance,
  getMyAttendance,
  getMyAttendanceSnapshot,
  getTodayAttendance,
  MyAttendanceResponse,
  reopenAttendance,
  updateAttendance,
  UpdateAttendancePayload,
  ReopenAttendancePayload,
} from '@/api/attendanceApi';

function getFriendlyLoadError(message?: string) {
  if (message?.toLowerCase().includes('not linked to a user')) {
    return 'Your login is not linked to an employee profile yet.';
  }
  if (message?.toLowerCase().includes('forbidden') || message?.toLowerCase().includes('access denied')) {
    return 'You do not have permission to view attendance.';
  }
  return 'Unable to load attendance right now.';
}

function getFriendlyActionError(message: string) {
  if (message.toLowerCase().includes('open attendance session')) return 'An attendance session is still open. Refreshing your attendance; complete the open session or ask HR to review the earlier record.';
  if (message.toLowerCase().includes('not linked to a user')) return 'Your login is not linked to an employee profile yet.';
  if (message.toLowerCase().includes('already checked in')) return 'You have already checked in for today.';
  if (message.toLowerCase().includes('already checked out')) return 'You have already checked out for today.';
  if (message.toLowerCase().includes('no check-in record')) return 'Check in first before checking out.';
  if (message.toLowerCase().includes('approved leave')) return 'Attendance cannot be marked while the employee is on approved leave.';
  return 'Attendance action could not be completed.';
}

export function useAttendance(filters: AttendanceFilters, scope: 'all' | 'me' = 'all') {
  const auth = useAuthSession();
  const organizationScopeKey = `${auth.user?.id}:${auth.organizationId}:${auth.activeBusinessUnitId}`;
  const [data, setData] = useState<AttendanceListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const {
    attentionFilter,
    date,
    department,
    employeeId,
    limit,
    organizationId,
    page,
    status,
  } = filters;

  useEffect(() => {
    let cancelled = false;
    const delay = setTimeout(fetchAttendance, 300);

    async function fetchAttendance() {
      setLoading(true);
      setError(null);
      try {
        const response = await (scope === 'me'
          ? getMyAttendance({ date, limit, page, status })
          : getAttendance({
              attentionFilter,
              date,
              department,
              employeeId,
              limit,
              organizationId,
              page,
              status,
            }));
        if (!cancelled) setData(response);
      } catch (err) {
        const message = err instanceof Error ? err.message : undefined;
        if (!cancelled) setError(getFriendlyLoadError(message));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    setLoading(true);
    setData(null);
    return () => {
      clearTimeout(delay);
      cancelled = true;
    };
  }, [
    attentionFilter,
    date,
    department,
    employeeId,
    limit,
    organizationId,
    page,
    scope,
    status,
    organizationScopeKey,
  ]);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await (scope === 'me'
        ? getMyAttendance({ date, limit, page, status })
        : getAttendance({
            attentionFilter,
            date,
            department,
            employeeId,
            limit,
            organizationId,
            page,
            status,
          }));
      setData(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      setError(getFriendlyLoadError(message));
    } finally {
      setLoading(false);
    }
  }, [
    attentionFilter,
    date,
    department,
    employeeId,
    limit,
    organizationId,
    page,
    scope,
    status,
    organizationScopeKey,
  ]);

  return { data, loading, error, refetch };
}

export function useTodayAttendance(date?: string) {
  const auth = useAuthSession();
  const isPlatformTenantView = isSuperAdminSession(auth);
  const activeOrganizationId = isPlatformTenantView
    ? getActiveOrganizationId()
    : auth.organizationId;
  const enabled = Boolean(auth.user) && (!isPlatformTenantView || activeOrganizationId != null);
  const organizationScopeKey = `${auth.user?.id}:${activeOrganizationId}:${auth.activeBusinessUnitId}`;
  const [data, setData] = useState<TodayAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestController = useRef<AbortController | null>(null);

  const fetchToday = useCallback(async (silent = false) => {
    if (!enabled) return;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    if (!silent) setLoading(true);
    setError(null);
    try {
      if (!silent) setData(null);
      setData(await getTodayAttendance(date, controller.signal));
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err instanceof Error ? err.message : undefined;
      setError(getFriendlyLoadError(message));
    } finally {
      if (!silent && requestController.current === controller) setLoading(false);
    }
  }, [date, enabled, organizationScopeKey]);

  useEffect(() => {
    if (!enabled) return;
    fetchToday();
    const refreshSilently = () => {
      if (document.visibilityState === 'visible') {
        void fetchToday(true);
      }
    };
    const interval = window.setInterval(refreshSilently, 30_000);
    window.addEventListener('focus', refreshSilently);
    document.addEventListener('visibilitychange', refreshSilently);

    return () => {
      requestController.current?.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshSilently);
      document.removeEventListener('visibilitychange', refreshSilently);
    };
  }, [fetchToday, enabled]);

  return { data: enabled ? data : null, loading: enabled && loading, error: enabled ? error : null, refetch: fetchToday };
}

export function useMyAttendanceSnapshot() {
  const scope = useAuthSession();
  const enabled = canLoadPersonalAttendance(scope);
  const scopeKey = `${scope.user?.id}:${scope.organizationId}:${scope.activeBusinessUnitId}`;
  const [dataScope, setDataScope] = useState('');
  const requestSequence = useRef(0);
  const [data, setData] = useState<MyAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSnapshot = useCallback(async (silent = false) => {
    const requestId = ++requestSequence.current;
    if (!enabled) { setData(null); setError(null); setLoading(false); setDataScope(scopeKey); return; }

    if (!silent) setLoading(true);
    setError(null);
    try {
      const snapshot = await getMyAttendanceSnapshot();
      if (requestId === requestSequence.current) { setData(snapshot); setDataScope(scopeKey); }
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      if (requestId === requestSequence.current) {
        setData(null);
        setError(getFriendlyLoadError(message));
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [scopeKey, enabled]);

  useEffect(() => {
    if (!enabled) return;
    void fetchSnapshot();
    const refreshSilently = () => {
      if (document.visibilityState === 'visible') {
        void fetchSnapshot(true);
      }
    };
    const interval = window.setInterval(refreshSilently, 30_000);
    window.addEventListener('focus', refreshSilently);
    document.addEventListener('visibilitychange', refreshSilently);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshSilently);
      document.removeEventListener('visibilitychange', refreshSilently);
    };
  }, [fetchSnapshot, enabled]);

  useEffect(() => () => { requestSequence.current += 1; }, []);

  return { data: enabled && dataScope === scopeKey ? data : null, loading: enabled && (loading || dataScope !== scopeKey && !error), error: enabled ? error : null, refetch: fetchSnapshot };
}

export function useEmployeeAttendance(employeeId: number, month?: string) {
  const [data, setData] = useState<EmployeeAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(Number.isInteger(employeeId) && employeeId > 0);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);

  const fetchEmployeeAttendance = useCallback(async () => {
    const requestId = ++requestSequence.current;
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      setData(null);
      setError('The employee ID is invalid.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getEmployeeAttendance(employeeId, month);
      if (requestId === requestSequence.current) setData(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      if (requestId === requestSequence.current) {
        setData(null);
        setError(getFriendlyLoadError(message));
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [employeeId, month]);

  useEffect(() => {
    void fetchEmployeeAttendance();
    return () => { requestSequence.current += 1; };
  }, [fetchEmployeeAttendance]);

  return { data, loading, error, refetch: fetchEmployeeAttendance };
}

function useAttendanceAction(action: (payload: AttendanceActionPayload) => Promise<unknown>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (payload: AttendanceActionPayload) => {
    setLoading(true);
    setError(null);
    try {
      return await action(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Attendance action failed';
      const requestId = err instanceof ApiError ? err.requestId : undefined;
      const reason = err instanceof ApiError && err.code === 'ATTENDANCE_REVIEW_REQUIRED'
        ? 'An earlier attendance record is still open. Ask HR to review it before starting another session.'
        : getFriendlyActionError(message);
      setError(reason + (requestId ? ` Reference: ${requestId}` : ''));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [action]);

  return { mutate, loading, error, setError };
}

export function useCheckIn() {
  return useAttendanceAction(checkIn);
}

export function useCheckOut() {
  return useAttendanceAction(checkOut);
}

export function useUpdateAttendance() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (attendanceId: number, payload: UpdateAttendancePayload) => {
    setLoading(true);
    setError(null);
    try {
      return await updateAttendance(attendanceId, payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance record could not be updated.');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const reopen = useCallback(async (attendanceId: number, payload: ReopenAttendancePayload) => {
    setLoading(true);
    setError(null);
    try {
      return await reopenAttendance(attendanceId, payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance could not be reopened.');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { mutate, reopen, loading, error, setError };
}

export function useAttendanceSummary(month?: string, employeeId?: number) {
  const [data, setData] = useState<AttendanceMonthlySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await getAttendanceSummary(month, employeeId);
      setData(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      setError(getFriendlyLoadError(message));
    } finally {
      setLoading(false);
    }
  }, [employeeId, month]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  return { data, loading, error, refetch: fetchSummary };
}
