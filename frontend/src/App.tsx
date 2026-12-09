import React from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminSetupPage } from './pages/AdminSetupPage';
import { ApprovalInboxPage } from './pages/ApprovalInboxPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { MyRequestsPage } from './pages/MyRequestsPage';
import { RequestDetailPage } from './pages/RequestDetailPage';
import { RequestFormPage } from './pages/RequestFormPage';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-sm text-slate-600">
        Initializing session...
      </div>
    );
  }
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  return <Layout>{children}</Layout>;
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  if (currentUser?.systemRole !== 'ADMIN') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-lg mx-auto text-center space-y-3 shadow-sm">
        <ShieldAlert className="w-8 h-8 text-red-700 mx-auto" />
        <h2 className="text-lg font-bold text-navy-900">Access Restricted</h2>
        <p className="text-sm text-slate-600">
          Dev / Admin Setup is restricted to authorized development administrators only.
        </p>
        <Link
          to="/dashboard"
          className="inline-flex items-center px-4 py-2 rounded bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold"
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
                <RequestFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests/:id/edit"
            element={
              <ProtectedRoute>
                <RequestFormPage />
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
            path="/my-requests"
            element={
              <ProtectedRoute>
                <MyRequestsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/approval-inbox"
            element={
              <ProtectedRoute>
                <ApprovalInboxPage />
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
