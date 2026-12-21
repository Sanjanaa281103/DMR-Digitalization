import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getStoredSessionToken,
  SESSION_STORAGE_KEY,
  setStoredSessionToken,
  setUnauthorizedHandler
} from '../services/apiClient';
import { SystemRole, User } from '../types';

const APPROVER_ROLES = new Set<SystemRole>([
  'MANAGER',
  'HOD',
  'GPS_TL_GL',
  'GPS_DM',
  'GPS_HOD'
]);

export type LoginResponse =
  | {
      status: 'AUTHENTICATED';
      token: string;
      authMode: 'mock-dev' | 'sso-oidc';
      user: User;
    }
  | {
      status: 'ACTIVATION_REQUIRED';
      activationToken: string;
      employeeCode: string;
      displayName: string;
      message: string;
    };

interface AuthContextValue {
  currentUser: User | null;
  isApprover: boolean;
  canCreateRequest: boolean;
  isGpsUser: boolean;
  authMode: 'mock-dev' | 'sso-oidc';
  loading: boolean;
  loginWithCredentials: (employeeId: string, password: string) => Promise<LoginResponse>;
  activateAccount: (input: {
    activationToken?: string;
    employeeId?: string;
    temporaryPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'mock-dev' | 'sso-oidc'>('mock-dev');
  const [loading, setLoading] = useState(true);

  const hydrateSession = useCallback(async () => {
    const token = getStoredSessionToken();
    if (!token) {
      setCurrentUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch<{ authMode: 'mock-dev' | 'sso-oidc'; user: User }>('/auth/me');
      if (getStoredSessionToken() !== token) {
        return;
      }
      setCurrentUser(res.user);
      setAuthMode(res.authMode);
    } catch {
      setStoredSessionToken(null);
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
      setCurrentUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_STORAGE_KEY && !e.newValue) {
        setCurrentUser(null);
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      const token = getStoredSessionToken();
      if (!token) {
        setCurrentUser(null);
      } else if (e.persisted) {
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
      body: JSON.stringify({ employeeId, password })
    });
    if (res.status === 'AUTHENTICATED') {
      setStoredSessionToken(res.token);
      setCurrentUser(res.user);
      setAuthMode(res.authMode);
    }
    return res;
  }, []);

  const activateAccount = useCallback(
    async (input: {
      activationToken?: string;
      employeeId?: string;
      temporaryPassword?: string;
      newPassword: string;
      confirmPassword: string;
    }) => {
      const res = await apiFetch<Extract<LoginResponse, { status: 'AUTHENTICATED' }>>(
        '/auth/activate',
        {
          method: 'POST',
          body: JSON.stringify(input)
        }
      );
      setStoredSessionToken(res.token);
      setCurrentUser(res.user);
      setAuthMode(res.authMode);
    },
    []
  );

  const logout = useCallback(async () => {
    const token = getStoredSessionToken();
    setStoredSessionToken(null);
    setCurrentUser(null);
    try {
      if (token) {
        await apiFetch('/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`
          }
        });
      }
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
