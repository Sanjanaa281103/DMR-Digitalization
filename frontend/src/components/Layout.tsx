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

function getInitials(name?: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isApprover, canCreateRequest, authMode, logout } = useAuth();
  const navigate = useNavigate();

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ...(canCreateRequest
      ? [
          { to: '/requests/new', label: 'Create Request', icon: FilePlus2 },
          { to: '/my-requests', label: 'My Requests', icon: FolderKanban }
        ]
      : [{ to: '/requests', label: 'All Requests', icon: FolderKanban }]),
    ...(isApprover
      ? [{ to: '/approval-inbox', label: 'Approval Inbox', icon: Inbox }]
      : []),
    ...(currentUser?.systemRole === 'ADMIN'
      ? [{ to: '/admin-setup', label: 'Dev / Admin Setup', icon: Settings }]
      : [])
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true, state: { signedOut: true } });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f6fa] text-slate-900">
      {/* Top Corporate Header */}
      <header className="bg-navy-950 text-white shadow-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-white/10 ring-1 ring-white/15 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 text-blue-200" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-white truncate">
                GPS Part Spec Change &amp; Change Point Information Sheet
              </h1>
              <p className="text-[11px] text-blue-200/90 hidden sm:block truncate">
                Standard Form Ref: DMR1213 &bull; 5-Stage Sequential Approval System
              </p>
            </div>
          </div>

          {currentUser && (
            <div className="flex items-center gap-3 shrink-0">
              <div className="hidden md:flex items-center gap-2.5 pr-1">
                <div
                  aria-hidden="true"
                  className="w-8 h-8 rounded-full bg-navy-700 ring-1 ring-white/20 flex items-center justify-center text-xs font-bold text-blue-100"
                >
                  {getInitials(currentUser.displayName)}
                </div>
                <div className="text-right">
                  <div className="text-xs sm:text-sm font-semibold leading-tight text-white">
                    {currentUser.displayName}{' '}
                    <span className="font-mono text-blue-200 font-normal">
                      ({currentUser.employeeCode})
                    </span>
                  </div>
                  <div className="text-[11px] text-blue-200/90">
                    {currentUser.roleTitle} &bull; {currentUser.department.code}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </div>

        {/* Navigation Bar */}
        <nav
          className="bg-navy-900 border-t border-white/10"
          aria-label="Main navigation"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                      isActive
                        ? 'border-blue-400 text-white bg-white/10'
                        : 'border-transparent text-blue-100/85 hover:text-white hover:bg-white/5'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7">
        {children}
      </main>

      <footer className="bg-white border-t border-slate-200/90 py-3.5 px-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>
            GPS Part Spec Change &amp; Change Point Information Sheet &bull; Standard Form Ref: DMR1213
          </span>
          {authMode === 'mock-dev' && (
            <span className="text-[11px] text-slate-400">
              Local Development Mode (Mock Auth &amp; Notifications)
            </span>
          )}
        </div>
      </footer>
    </div>
  );
};
