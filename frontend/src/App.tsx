import React, { Suspense, useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';

const AdminSetupPage = React.lazy(() =>
  import('./pages/AdminSetupPage').then((m) => ({ default: m.AdminSetupPage }))
);
const ApprovalInboxPage = React.lazy(() =>
  import('./pages/ApprovalInboxPage').then((m) => ({ default: m.ApprovalInboxPage }))
);
const DashboardPage = React.lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const DevToolsPage = React.lazy(() =>
  import('./pages/DevToolsPage').then((m) => ({ default: m.DevToolsPage }))
);
const MyRequestsPage = React.lazy(() =>
  import('./pages/MyRequestsPage').then((m) => ({ default: m.MyRequestsPage }))
);
const RequestDetailPage = React.lazy(() =>
  import('./pages/RequestDetailPage').then((m) => ({ default: m.RequestDetailPage }))
);
const RequestFormPage = React.lazy(() =>
  import('./pages/RequestFormPage').then((m) => ({ default: m.RequestFormPage }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center shadow-sm">
    <div className="w-7 h-7 rounded-full border-2 border-blue-200 border-t-[#185fa8] animate-spin mx-auto mb-3" />
    <p className="text-sm font-medium text-slate-600">Loading page...</p>
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const verifySessionOnHistoryNavigation = () => {
      if (!currentUser) {
        navigate('/login', { replace: true });
      }
    };
    window.addEventListener('popstate', verifySessionOnHistoryNavigation);
    window.addEventListener('pageshow', verifySessionOnHistoryNavigation);
    return () => {
      window.removeEventListener('popstate', verifySessionOnHistoryNavigation);
      window.removeEventListener('pageshow', verifySessionOnHistoryNavigation);
    };
  }, [currentUser, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-sm text-slate-600">
        <div className="w-7 h-7 rounded-full border-2 border-navy-200 border-t-navy-800 animate-spin" />
        <span>Initializing secure session...</span>
      </div>
    );
  }
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  return (
    <Layout>
      <Suspense fallback={<RouteLoadingFallback />}>{children}</Suspense>
    </Layout>
  );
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
          Admin Setup is restricted to authorized system administrators only.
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
          <Route
            path="/dev-tools"
            element={
              <ProtectedRoute>
                <DevToolsPage />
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
