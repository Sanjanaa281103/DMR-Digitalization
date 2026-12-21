import React, { useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { getStoredSessionToken } from './services/apiClient';
import { AdminSetupPage } from './pages/AdminSetupPage';
import { ApprovalInboxPage } from './pages/ApprovalInboxPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { MyRequestsPage } from './pages/MyRequestsPage';
import { RequestDetailPage } from './pages/RequestDetailPage';
import { RequestFormPage } from './pages/RequestFormPage';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, loading, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const verifySessionOnHistoryNavigation = () => {
      if (!getStoredSessionToken()) {
        logout();
        navigate('/login', { replace: true });
      }
    };
    window.addEventListener('popstate', verifySessionOnHistoryNavigation);
    window.addEventListener('pageshow', verifySessionOnHistoryNavigation);
    return () => {
      window.removeEventListener('popstate', verifySessionOnHistoryNavigation);
      window.removeEventListener('pageshow', verifySessionOnHistoryNavigation);
    };
  }, [logout, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-sm text-slate-600">
        <div className="w-7 h-7 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin" />
        <span>Initializing secure session...</span>
      </div>
    );
  }
  if (!currentUser || !getStoredSessionToken()) {
    const requestedPath = `${location.pathname}${location.search}`;
    const loginTarget =
      requestedPath && requestedPath !== '/' && !requestedPath.startsWith('/login')
        ? `/login?redirect=${encodeURIComponent(requestedPath)}`
        : '/login';
    return <Navigate to={loginTarget} replace />;
  }
  return <Layout>{children}</Layout>;
};

const RequesterRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { canCreateRequest } = useAuth();
  if (!canCreateRequest) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-lg mx-auto text-center space-y-3 shadow-sm mt-6">
        <div className="w-12 h-12 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6 text-red-700" />
        </div>
        <h2 className="text-lg font-bold text-navy-900">Access Restricted</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Creating change requests and viewing My Requests are restricted to authorized non-GPS requester roles.
        </p>
        <Link
          to="/dashboard"
          className="inline-flex items-center px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }
  return <>{children}</>;
};

const ApproverRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isApprover } = useAuth();
  if (!isApprover) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-lg mx-auto text-center space-y-3 shadow-sm mt-6">
        <div className="w-12 h-12 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6 text-red-700" />
        </div>
        <h2 className="text-lg font-bold text-navy-900">Approval Inbox Restricted</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          The Approval Inbox is restricted to authorized approvers (Department Managers, HODs, and GPS workflow approvers).
        </p>
        <Link
          to="/dashboard"
          className="inline-flex items-center px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }
  return <>{children}</>;
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  if (currentUser?.systemRole !== 'ADMIN') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-lg mx-auto text-center space-y-3 shadow-sm mt-6">
        <div className="w-12 h-12 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6 text-red-700" />
        </div>
        <h2 className="text-lg font-bold text-navy-900">Access Restricted</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Dev / Admin Setup is restricted to authorized development administrators only.
        </p>
        <Link
          to="/dashboard"
          className="inline-flex items-center px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests/new"
            element={
              <ProtectedRoute>
                <RequesterRoute>
                  <RequestFormPage />
                </RequesterRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests/:id/edit"
            element={
              <ProtectedRoute>
                <RequesterRoute>
                  <RequestFormPage />
                </RequesterRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests/:id"
            element={
              <ProtectedRoute>
                <RequestDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests"
            element={
              <ProtectedRoute>
                <MyRequestsPage listMode="all" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-requests"
            element={
              <ProtectedRoute>
                <RequesterRoute>
                  <MyRequestsPage />
                </RequesterRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/approval-inbox"
            element={
              <ProtectedRoute>
                <ApproverRoute>
                  <ApprovalInboxPage />
                </ApproverRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-setup"
            element={
              <ProtectedRoute>
                <AdminRoute>
                  <AdminSetupPage />
                </AdminRoute>
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
