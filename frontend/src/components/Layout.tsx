import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FilePlus2,
  FolderKanban,
  Inbox,
  Settings,
  LogOut,
  FileText
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, logout } = useAuth();
  const navigate = useNavigate();

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/requests/new', label: 'Create Request', icon: FilePlus2 },
    { to: '/my-requests', label: 'My Requests', icon: FolderKanban },
    { to: '/approval-inbox', label: 'Approval Inbox', icon: Inbox },
    ...(currentUser?.systemRole === 'ADMIN'
      ? [{ to: '/admin-setup', label: 'Dev / Admin Setup', icon: Settings }]
      : [])
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      {/* Top Corporate Header */}
      <header className="bg-navy-900 text-white border-b border-navy-700 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded bg-navy-700 border border-navy-600 flex items-center justify-center">
              <FileText className="w-5 h-5 text-blue-200" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight">
                GPS Part Spec Change &amp; Change Point Information Sheet
              </h1>
              <p className="text-xs text-blue-200 hidden sm:block">
                Standard Form Ref: DMR1213 &bull; 5-Stage Sequential Approval System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">

            {currentUser && (
              <div className="flex items-center gap-3">
                <div className="text-right hidden sm:block">
                  <div className="text-sm font-semibold leading-tight">
                    {currentUser.displayName} ({currentUser.employeeCode})
                  </div>
                  <div className="text-xs text-blue-200">
                    {currentUser.roleTitle} &bull; {currentUser.department.code}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-navy-800 hover:bg-navy-700 border border-navy-600 text-xs font-medium text-white"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Bar */}
        <nav className="bg-navy-800 border-t border-navy-700" aria-label="Main navigation">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                      isActive
                        ? 'border-blue-300 text-white bg-navy-900/50'
                        : 'border-transparent text-blue-100 hover:text-white hover:bg-navy-700/50'
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {children}
      </main>

      <footer className="bg-white border-t border-slate-200 py-3 text-center text-xs text-slate-500">
        GPS Part Spec Change &amp; Change Point Information Sheet &bull; Standard Form Ref: DMR1213
      </footer>
    </div>
  );
};
