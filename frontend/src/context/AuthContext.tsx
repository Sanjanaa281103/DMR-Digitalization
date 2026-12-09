import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getStoredSessionToken,
  setStoredSessionToken
} from '../services/apiClient';
import { User } from '../types';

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
    try {
      if (getStoredSessionToken()) {
        await apiFetch('/auth/logout', { method: 'POST' });
      }
    } catch {
      // Clear client session even if server session already expired
    } finally {
      setStoredSessionToken(null);
      setCurrentUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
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
