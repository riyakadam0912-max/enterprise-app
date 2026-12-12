import axios, {
  AxiosError,
  InternalAxiosRequestConfig,
} from 'axios';

import { toast } from '@/providers/toast-provider';
import { extractApiErrorMessage } from '@/lib/api-errors';
import {
  clearAuthSession,
  setAuthSession,
  setActiveOrganization,
  getActiveOrganizationId,
  getActiveBusinessUnitId,
  getAuthSessionSnapshot,
  type AuthUser,
} from '@/stores/auth-store';

import { clientEnv } from '@/config/env';

const API_URL = clientEnv.NEXT_PUBLIC_API_URL;

interface AuthRefreshPayload {
  user: AuthUser;
  role: string;
  roles: string[];
  permissions: string[];
  employeeId: number | null;
  organizationId: number | null;
  organizationSlug?: string | null;
  organizationName?: string | null;
  organizationLogo?: string | null;
  isSuperAdmin?: boolean;
  isPlatformAdmin?: boolean;
}

let isRefreshing = false;
let authFailureHandled = false;

let tenantContextExitInProgress = false;
const tenantRequestControllers = new Set<AbortController>();

export function beginTenantContextExit(): void {
  tenantContextExitInProgress = true;
  tenantRequestControllers.forEach((controller) => controller.abort());
  tenantRequestControllers.clear();
}

function releaseTenantRequest(config: (InternalAxiosRequestConfig & {
  __tenantRequestController?: AbortController;
}) | undefined): void {
  const controller = config?.__tenantRequestController;
  if (controller) tenantRequestControllers.delete(controller);
}

let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

const AUTH_REFRESH_LOCK = 'enterprise-auth-refresh';

export function withAuthRefreshLock<T>(refresh: () => Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined' || !navigator.locks) {
    return refresh();
  }

  return navigator.locks.request(AUTH_REFRESH_LOCK, refresh).then((result) => result);
}

function clearAuthState() {
  clearAuthSession();
}

function handleSessionExpired(error: unknown): void {
  if (authFailureHandled) return;
  authFailureHandled = true;
  clearAuthState();
  processQueue(error instanceof Error ? error : new Error('Session expired'));
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    window.location.assign('/login?reason=session-expired');
  }
}

function processQueue(error: Error | null) {
  failedQueue.forEach((promise) => {
    if (error) {
      promise.reject(error);
    } else {
      promise.resolve(undefined);
    }
  });

  failedQueue = [];
}

export const axiosClient = axios.create({
  baseURL: API_URL,

  withCredentials: true,
});



/* REQUEST INTERCEPTOR */

axiosClient.interceptors.request.use(
  (config) => {
    if (typeof window !== 'undefined') {
      const requestedOrganizationId = config.headers?.['X-Organization-Id'];
      if (tenantContextExitInProgress && requestedOrganizationId) {
        throw new axios.CanceledError('Organization context is being cleared');
      }

      // Attendance is protected; do not restart its requests after session loss.
      const attendanceRequest = /(?:^|\/)attendance(?:\/|$)/.test((config.url ?? '').split('?')[0]);
      if (attendanceRequest && !getAuthSessionSnapshot().user) {
        throw new axios.CanceledError('Authentication is required');
      }
      try {
        const session = getAuthSessionSnapshot();
        const isPrivilegedTenantContext =
          session.isSuperAdmin ||
          session.isPlatformAdmin ||
          session.role === 'ADMIN' ||
          session.isBusinessUnitAdmin;
        const requestUrl = config.url ?? '';
        const isAuthRequest = requestUrl.includes('/auth/');
        const isOrganizationDiscoveryRequest = requestUrl
          .split('?')[0]
          .endsWith('/organizations/accessible');
        // Personal attendance belongs to the signed-in user's home organization.
        // Do not apply an administrator's selected tenant or business-unit scope
        // to this endpoint; organization-level attendance uses those headers.
        const isPersonalAttendanceRequest = requestUrl
          .split('?')[0]
          .endsWith('/attendance/my');

        config.headers = config.headers ?? {};

        const isFormDataRequest =
          typeof FormData !== 'undefined' && config.data instanceof FormData;

        if (isFormDataRequest) {
          delete config.headers['Content-Type'];
          delete config.headers['content-type'];
        } else if (!config.headers['Content-Type'] && !config.headers['content-type']) {
          config.headers['Content-Type'] = 'application/json';
        }

        // Add X-Organization-Id for privileged users when explicitly selected
        if (
          isPrivilegedTenantContext &&
          !isAuthRequest &&
          !isOrganizationDiscoveryRequest &&
          !isPersonalAttendanceRequest
        ) {
          const activeOrgId = getActiveOrganizationId();
          if (activeOrgId != null) {
            tenantContextExitInProgress = false;
            config.headers['X-Organization-Id'] = String(activeOrgId);
            if (!config.signal) {
              const controller = new AbortController();
              config.signal = controller.signal;
              (config as InternalAxiosRequestConfig & {
                __tenantRequestController?: AbortController;
              }).__tenantRequestController = controller;
              tenantRequestControllers.add(controller);
            }
          } else {
            delete config.headers['X-Organization-Id'];
          }
        } else {
          delete config.headers['X-Organization-Id'];
        }

        // Add X-Business-Unit-Id when a specific BU is selected
        // Only sent for non-auth endpoints
        if (!isAuthRequest && !isPersonalAttendanceRequest) {
          const activeBUId = getActiveBusinessUnitId();
          if (activeBUId != null) {
            config.headers['X-Business-Unit-Id'] = String(activeBUId);
          } else {
            // If user can select all BUs and no specific one is selected, send ALL
            if (session.canSelectAllBusinessUnits) {
              config.headers['X-Business-Unit-Id'] = 'ALL';
            } else {
              delete config.headers['X-Business-Unit-Id'];
            }
          }
        } else {
          delete config.headers['X-Business-Unit-Id'];
        }
      } catch {
        // Non-critical: proceed without headers
      }
    }

    return config;
  },

  (error) => Promise.reject(error),
);



/* RESPONSE INTERCEPTOR */

axiosClient.interceptors.response.use(

  (response) => {
    releaseTenantRequest(response.config);
    return response;
  },

  async (error: AxiosError) => {

    releaseTenantRequest(error.config as InternalAxiosRequestConfig | undefined);

    const originalRequest =
      error.config as InternalAxiosRequestConfig & {
        _retry?: boolean;
        _skipAuthRefresh?: boolean;
      };

    const status = error.response?.status;

    const message = extractApiErrorMessage(
      error,
      'Request failed'
    );


    /* AUTH ENDPOINTS */

    const isAuthEndpoint =
      originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.includes('/auth/register') ||
      originalRequest?.url?.includes('/auth/refresh');



    /* REFRESH TOKEN FLOW */

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest._skipAuthRefresh &&
      !isAuthEndpoint &&
      !authFailureHandled
    ) {

      originalRequest._retry = true;

      if (isRefreshing) {

        return new Promise((resolve, reject) => {

          failedQueue.push({
            resolve,
            reject,
          });

        }).then(() => {

          return axiosClient(originalRequest);

        });

      }





      isRefreshing = true;



      try {

        const response = await withAuthRefreshLock(() =>
          axiosClient.post<{
            success: boolean;
            message: string;
            data: AuthRefreshPayload;
          }>('/auth/refresh', undefined, { _skipAuthRefresh: true } as never),
        );

        const payload = response.data?.data;

        const previouslySelectedOrgId = getActiveOrganizationId();

        if (payload) {

          setAuthSession({
            ...getAuthSessionSnapshot(),
            user: payload.user,

            role: payload.role,

            roles: payload.roles,

            permissions: payload.permissions,

            employeeId: payload.employeeId,
            employeeOrganizationId: payload.employeeId != null ? payload.organizationId : null,

            organizationId: payload.organizationId,
            organizationSlug: payload.organizationSlug ?? null,
            organizationName: payload.organizationName ?? null,
            organizationLogo: payload.organizationLogo ?? null,
            isSuperAdmin: payload.isSuperAdmin,
            isPlatformAdmin: payload.isPlatformAdmin,
          });

          if (
            previouslySelectedOrgId != null &&
            (payload.organizationId == null ||
              Number(payload.organizationId) !== previouslySelectedOrgId)
          ) {
            setActiveOrganization(previouslySelectedOrgId);
          }
        }

        processQueue(null);
        authFailureHandled = false;

        return axiosClient(originalRequest);

      }

      catch (refreshError) {

        if ((refreshError as AxiosError).response?.status === 401) {
          handleSessionExpired(refreshError);
        } else {
          processQueue(refreshError as Error);
        }

        return Promise.reject(refreshError);

      }

      finally {

        isRefreshing = false;

      }
    }



    /* OTHER ERRORS */

    if (
      typeof window !== 'undefined' &&
      status &&
      status !== 401 &&
      !(
        status === 400 &&
        originalRequest?.url?.split('?')[0].endsWith('/projects/query') &&
        /^property (?:page|pageSize|search|status|priority|managerId|startFrom|endTo|sortBy|sortDirection) should not exist/.test(message)
      )
    ) {

      toast.error(
        'Request failed',
        message
      );

    }



    return Promise.reject(error);
  },
);
