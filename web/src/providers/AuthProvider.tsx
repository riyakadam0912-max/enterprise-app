'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';

import { ApiError, apiClient } from '@/api/apiClient';

import {
  clearAuthSession,
  getActiveOrganizationId,
  getAuthSessionSnapshot,
  setAuthSession,
  setActiveOrganization,
  useAuthSession,
} from '@/stores/auth-store';

import {
  getCurrentUser,
  loginUser,
  logoutUser,
} from '@/api/authApi';

import type { AuthSession } from '@/stores/auth-store';

type BusinessUnitAccessResponse = {
  units: AuthSession['availableBusinessUnits'];
  canSelectAll: boolean;
  assignedUnitId: number | null;
  isBusinessUnitAdmin: boolean;
};

async function hydrateBusinessUnitAccess() {
  const session = getAuthSessionSnapshot();
  if (session.isSuperAdmin && getActiveOrganizationId() == null) {
    return;
  }

  try {
    const access = await apiClient<BusinessUnitAccessResponse>('/me/business-units');
    const current = getAuthSessionSnapshot();
    const allowedIds = new Set(access.units.map((unit) => unit.id));
    setAuthSession({
      ...current,
      availableBusinessUnits: access.units,
      canSelectAllBusinessUnits: access.canSelectAll,
      isBusinessUnitAdmin: access.isBusinessUnitAdmin,
      activeBusinessUnitId:
        current.activeBusinessUnitId != null && allowedIds.has(current.activeBusinessUnitId)
          ? current.activeBusinessUnitId
          : null,
    });
  } catch {
    // Keep sign-in usable if BU context discovery is temporarily unavailable.
  }
}

export type AuthStatus = {
  session: AuthSession;
  authenticated: boolean;
  loading: boolean;

  login: (
    email: string,
    password: string,
  ) => Promise<void>;

  logout: () => Promise<void>;
};

const AuthContext =
  createContext<AuthStatus | null>(null);

export function AuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = useAuthSession();
  const pathname = usePathname();
  const bootstrapAttemptedRef = useRef(false);

  const [loading, setLoading] =
    useState(true);

  const authenticated =
    session.user !== null;

  useEffect(() => {
    if (!authenticated) return;
    const refreshPermissions = async () => {
      if (document.visibilityState !== 'visible') return;
      const userId = getAuthSessionSnapshot().user?.id;
      try {
        const current = await getCurrentUser();
        if (userId != null && getAuthSessionSnapshot().user?.id === userId && current.user.id === userId) {
          setAuthSession({ ...getAuthSessionSnapshot(), role: current.role, roles: current.roles, permissions: current.permissions, isSuperAdmin: current.isSuperAdmin, isPlatformAdmin: current.isPlatformAdmin });
        }
      } catch {
        // Keep the current session if the network is temporarily unavailable.
      }
    };
    window.addEventListener('focus', refreshPermissions);
    document.addEventListener('visibilitychange', refreshPermissions);
    return () => {
      window.removeEventListener('focus', refreshPermissions);
      document.removeEventListener('visibilitychange', refreshPermissions);
    };
  }, [authenticated]);



  useEffect(() => {

    if (bootstrapAttemptedRef.current) {
      return;
    }

    bootstrapAttemptedRef.current = true;

    async function bootstrapAuth() {
      const priorUserId = getAuthSessionSnapshot().user?.id;
      if (priorUserId == null) {
        setLoading(false);
        return;
      }

      // A persisted session is sufficient to render the application shell.
      // Revalidate it in the background instead of blocking every page on
      // the network round trip to /auth/me.
      setLoading(false);

      const selectedOrganizationId = getActiveOrganizationId();
      try {
        const current = await getCurrentUser();

        setAuthSession({

          user: current.user,

          role: current.role,

          roles: current.roles,

          permissions: current.permissions,

          employeeId: current.employeeId,
          employeeOrganizationId: current.employeeId != null ? current.organizationId : null,
          organizationId: current.organizationId,
          organizationSlug: current.organizationSlug,
          organizationName: current.organizationName,
          organizationLogo: current.organizationLogo,
          isSuperAdmin: current.isSuperAdmin,
          isPlatformAdmin: current.isPlatformAdmin,

        });

        if (selectedOrganizationId != null && current.user.id === priorUserId) {
          // Restore management context while retaining the employee's home organization.
          setActiveOrganization(selectedOrganizationId);
        }

        void hydrateBusinessUnitAccess();

      }

      catch (error) {

        if (

          error instanceof ApiError &&

          error.status === 401

        ) {
          clearAuthSession();

          return;
        }
      }

      finally {
        setLoading(false);
      }
    }

    bootstrapAuth();

  }, [pathname]);





  const login = useCallback(

    async (

      email: string,

      password: string,

    ) => {

      const data =
        await loginUser(
          email,
          password,
        );



      setAuthSession({

        user: data.user,

        role: data.role,

        roles: data.roles,

        permissions:
          data.permissions,

        employeeId:
          data.employeeId,
        employeeOrganizationId: data.employeeId != null ? data.organizationId : null,
        organizationId:
          data.organizationId,
        organizationSlug:
          data.organizationSlug,
        organizationName: data.organizationName,
        organizationLogo: data.organizationLogo,
        isSuperAdmin:
          data.isSuperAdmin,
        isPlatformAdmin:
          data.isPlatformAdmin,

      });

      await hydrateBusinessUnitAccess();

    },

    [],

  );





  const logout = useCallback(

    async () => {

      try {

        await logoutUser();

      }

      catch {
        // Ignore logout network errors; always clear local session
      }

      finally {

        clearAuthSession();

      }

    },

    [],

  );





  const value = useMemo(

    () => ({

      session,

      authenticated,

      loading,

      login,

      logout,

    }),

    [

      session,

      authenticated,

      loading,

      login,

      logout,

    ],

  );





  return (

    <AuthContext.Provider value={value}>

      {children}

    </AuthContext.Provider>

  );
}





export function useAuth() {

  const context =
    useContext(AuthContext);



  if (!context) {

    throw new Error(

      'useAuth must be used within an AuthProvider',

    );

  }



  return context;
}
