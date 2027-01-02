import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  SESSION_SIGNOUT_EVENT_KEY,
  setUnauthorizedHandler
} from '../services/apiClient';
import {
  clearReferenceCatalogCache,
  setSessionCacheKey
} from '../services/referenceCatalogCache';
import { SystemRole, User } from '../types';

const APPROVER_ROLES = new Set<SystemRole>([
  'MANAGER',
  'HOD',
  'GPS_TL_GL',
  'GPS_DM',
  'GPS_HOD'
]);

export interface LoginResponse {
  status: 'AUTHENTICATED';
  token?: string;
  authMode: 'password';
  user: User;
}

interface AuthContextValue {
  currentUser: User | null;
  isApprover: boolean;
  canCreateRequest: boolean;
  isGpsUser: boolean;
  authMode: 'password';
  loading: boolean;
  loginWithCredentials: (employeeId: string, password: string) => Promise<LoginResponse>;
  requestAccountActivation: (employeeId: string) => Promise<{ message: string }>;
  activateAccount: (input: {
    employeeId: string;
    verificationCode: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'password'>('password');
  const [loading, setLoading] = useState(true);

  const hydrateSession = useCallback(async () => {
    try {
      const res = await apiFetch<{ authMode: 'password'; user: User }>('/auth/me');
      setSessionCacheKey(res.user.id);
      setCurrentUser(res.user);
      setAuthMode(res.authMode);
    } catch {
      setSessionCacheKey(null);
      setCurrentUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSessionCacheKey(null);
      setCurrentUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_SIGNOUT_EVENT_KEY && e.newValue) {
        setSessionCacheKey(null);
        setCurrentUser(null);
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        hydrateSession();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [hydrateSession]);

  const loginWithCredentials = useCallback(async (employeeId: string, password: string) => {
    const res = await apiFetch<LoginResponse>('/auth/login', {
      method: 'POST',
      headers: { 'X-Auth-Transport': 'cookie' },
      body: JSON.stringify({ employeeId, password })
    });
    if (res.status === 'AUTHENTICATED') {
      setSessionCacheKey(res.user.id);
      setCurrentUser(res.user);
      setAuthMode(res.authMode);
    }
    return res;
  }, []);

  const requestAccountActivation = useCallback(async (employeeId: string) => {
    return apiFetch<{ message: string }>('/auth/activate/request', {
      method: 'POST',
      body: JSON.stringify({ employeeId })
    });
  }, []);

  const activateAccount = useCallback(
    async (input: {
      employeeId: string;
      verificationCode: string;
      newPassword: string;
      confirmPassword: string;
    }) => {
      const res = await apiFetch<LoginResponse>('/auth/activate', {
        method: 'POST',
        headers: { 'X-Auth-Transport': 'cookie' },
        body: JSON.stringify(input)
      });
      setSessionCacheKey(res.user.id);
      setCurrentUser(res.user);
      setAuthMode(res.authMode);
    },
    []
  );

  const logout = useCallback(async () => {
    setSessionCacheKey(null);
    clearReferenceCatalogCache();
    setCurrentUser(null);
    try {
      localStorage.setItem(SESSION_SIGNOUT_EVENT_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
    try {
      await apiFetch('/auth/logout', {
        method: 'POST'
      });
    } catch {
      // Session already cleared client-side
    }
  }, []);

  const isGpsUser = Boolean(
    currentUser &&
      (currentUser.isGpsUser ??
        (Boolean(currentUser.department?.isGpsDepartment) ||
          currentUser.systemRole === 'GPS_TL_GL' ||
          currentUser.systemRole === 'GPS_DM' ||
          currentUser.systemRole === 'GPS_HOD'))
  );

  const canCreateRequest = Boolean(
    currentUser &&
      (currentUser.canCreateRequest ?? (currentUser.systemRole === 'REQUESTER' && !isGpsUser))
  );

  const isApprover = Boolean(
    currentUser && (currentUser.isApprover ?? APPROVER_ROLES.has(currentUser.systemRole))
  );

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isApprover,
        canCreateRequest,
        isGpsUser,
        authMode,
        loading,
        loginWithCredentials,
        requestAccountActivation,
        activateAccount,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
