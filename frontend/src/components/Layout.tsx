import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FilePlus2,
  FolderKanban,
  Inbox,
  Settings,
  Wrench,
  LogOut
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatDesignationDisplay } from '../utils/designationDisplay';

function getInitials(name?: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isApprover, canCreateRequest, logout } = useAuth();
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
      ? [{ to: '/admin-setup', label: 'Admin Setup', icon: Settings }]
      : []),
    ...(currentUser?.isDeveloper
      ? [{ to: '/dev-tools', label: 'Dev Tools', icon: Wrench }]
      : [])
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true, state: { signedOut: true } });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f1f5fa] text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3.5 focus:py-2 focus:rounded-lg focus:bg-[#0f4c81] focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Compact TIEI Corporate Header */}
      <header className="bg-white border-b border-slate-200/90 sticky top-0 z-30 shadow-[0_2px_10px_-3px_rgba(15,39,68,0.08)]">
        {/* Subtle Corporate Top Accent Bar */}
        <div
          className="h-[3px] w-full bg-gradient-to-r from-[#0f4c81] via-[#1565a8] to-[#0d9488]"
          aria-hidden="true"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-[116px] sm:w-[132px] h-[28px] sm:h-[32px] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/TIEI_Logo.png"
                alt="TIEI India Logo"
                className="w-[174px] sm:w-[198px] max-w-none h-auto object-contain select-none"
              />
            </div>
            <div className="h-7 w-px bg-slate-200 hidden sm:block shrink-0" aria-hidden="true" />
            <h1 className="text-base sm:text-[18px] font-extrabold tracking-tight bg-gradient-to-r from-[#1565a8] via-[#0e7490] to-[#0d9488] bg-clip-text text-transparent truncate">
              GPS Part Spec Change Management
            </h1>
          </div>

          {currentUser && (
            <div className="flex items-center gap-3 shrink-0">
              <div className="hidden md:flex items-center gap-2.5 pl-2 pr-3 py-1 rounded-full bg-slate-50/90 border border-slate-200/80">
                <div
                  aria-hidden="true"
                  className="w-7 h-7 rounded-full bg-gradient-to-br from-[#0f4c81] to-[#185fa8] flex items-center justify-center text-[11px] font-bold text-white shadow-sm"
                >
                  {getInitials(currentUser.displayName)}
                </div>
                <div className="text-left leading-tight">
                  <div className="text-xs font-semibold text-navy-900">
                    {currentUser.displayName}
                  </div>
                  <div className="text-[10.5px] font-medium text-slate-500">
                    {currentUser.roleTitleDisplay || formatDesignationDisplay(currentUser.roleTitle)}{' '}
                    &bull; {currentUser.department?.name || currentUser.department?.code}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-700 hover:text-navy-900 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
                Sign Out
              </button>
            </div>
          )}
        </div>

        {/* Navigation Bar */}
        <nav
          className="bg-[#f8fafd] border-t border-slate-200/75"
          aria-label="Main navigation"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1.5 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 whitespace-nowrap transition-all ${
                      isActive
                        ? 'border-[#185fa8] text-[#0f4c81] bg-white shadow-[inset_0_1px_0_rgba(24,95,168,0.04)]'
                        : 'border-transparent text-slate-600 hover:text-navy-900 hover:bg-white/60'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#185fa8]' : 'text-slate-400'
                        }`}
                      />
                      {item.label}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content Area */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5">
        {children}
      </main>

      <footer className="bg-white border-t border-slate-200/90 py-3 px-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>GPS Part Specification Change Management</span>
          <span className="text-[11px] text-slate-400">TIEI</span>
        </div>
      </footer>
    </div>
  );
};
