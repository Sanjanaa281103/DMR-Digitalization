import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
  UserCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../services/apiClient';
import { NotificationLog } from '../types';

type LoginView =
  | 'signin'
  | 'activate-challenge'
  | 'activate-direct'
  | 'forgot-password'
  | 'reset-password';

interface AuthStatusResponse {
  authMode: 'mock-dev' | 'sso-oidc';
  productionAuthConnected: boolean;
  ssoProvider: string;
  mockEmployeeAuthEnabled: boolean;
}

const INPUT_BASE =
  'w-full h-[42px] rounded-lg border text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 focus:bg-white';

const PRIMARY_BTN =
  'w-full h-[46px] inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#185fa8] hover:bg-[#134e8b] active:bg-[#0f4074] text-white text-sm font-semibold shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed';

function getSafeRedirectTarget(search: string): string {
  const raw = new URLSearchParams(search).get('redirect');
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return '/dashboard';
  }
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin !== window.location.origin || parsed.pathname.startsWith('/login')) {
      return '/dashboard';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/dashboard';
  }
}

export const LoginPage: React.FC = () => {
  const { currentUser, loginWithCredentials, activateAccount, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const signedOut = Boolean((location.state as { signedOut?: boolean } | null)?.signedOut);
  const hasExplicitRedirect = Boolean(new URLSearchParams(location.search).get('redirect'));
  const redirectTarget = getSafeRedirectTarget(location.search);

  const [view, setView] = useState<LoginView>('signin');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);

  // Sign-In state
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Activation state
  const [activationToken, setActivationToken] = useState('');
  const [activationDisplayName, setActivationDisplayName] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [showTempPassword, setShowTempPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Forgot / Reset Password state
  const [verificationCode, setVerificationCode] = useState('');
  const [devResetPreviews, setDevResetPreviews] = useState<NotificationLog[]>([]);
  const [showDevPreviews, setShowDevPreviews] = useState(false);

  // Feedback & loading
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const resetFormFields = () => {
    setEmployeeId('');
    setPassword('');
    setShowPassword(false);
    setActivationToken('');
    setActivationDisplayName('');
    setTemporaryPassword('');
    setShowTempPassword(false);
    setNewPassword('');
    setShowNewPassword(false);
    setConfirmPassword('');
    setShowConfirmPassword(false);
    setVerificationCode('');
    setDevResetPreviews([]);
    setShowDevPreviews(false);
  };

  useEffect(() => {
    if (currentUser && !hasExplicitRedirect) {
      navigate(redirectTarget, { replace: true });
      return;
    }

    resetFormFields();
    setView('signin');
    setError(null);
    setFieldErrors({});
    if (signedOut) {
      setInfoMessage('You have signed out safely.');
      // Clear React Router location state so a refresh or revisit never re-shows the sign-out banner
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }

    apiFetch<AuthStatusResponse>('/auth/status')
      .then((res) => setAuthStatus(res))
      .catch(() => undefined);
  }, [currentUser, hasExplicitRedirect, location.pathname, location.search, navigate, redirectTarget, signedOut]);

  useEffect(() => {
    const onPageShow = () => {
      if (!currentUser) {
        resetFormFields();
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [currentUser]);

  const clearFeedback = () => {
    setError(null);
    setFieldErrors({});
    setInfoMessage(null);
  };

  const switchView = (next: LoginView) => {
    clearFeedback();
    setView(next);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const clientFieldErrors: Record<string, string> = {};
    if (!employeeId.trim()) {
      clientFieldErrors.employeeId = 'Employee ID is required.';
    }
    if (!password) {
      clientFieldErrors.password = 'Password is required.';
    }
    if (Object.keys(clientFieldErrors).length > 0) {
      setFieldErrors(clientFieldErrors);
      setError('Please enter both Employee ID and Password.');
      return;
    }

    setSubmitting(true);
    try {
      if (currentUser) {
        await logout();
      }
      const result = await loginWithCredentials(employeeId.trim(), password);
      if (result.status === 'ACTIVATION_REQUIRED') {
        setActivationToken(result.activationToken);
        setActivationDisplayName(result.displayName);
        setEmployeeId(result.employeeCode);
        setPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setInfoMessage(result.message);
        setView('activate-challenge');
        return;
      }
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSubmitting(true);
    try {
      if (currentUser) {
        await logout();
      }
      await activateAccount(
        view === 'activate-challenge'
          ? { activationToken, newPassword, confirmPassword }
          : {
            employeeId: employeeId.trim(),
            temporaryPassword,
            newPassword,
            confirmPassword
          }
      );
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setError(err instanceof Error ? err.message : 'Account activation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!employeeId.trim()) {
      setFieldErrors({ employeeId: 'Employee ID is required.' });
      setError('Please enter your Employee ID.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ employeeId: employeeId.trim() })
      });
      setInfoMessage(res.message);
      setVerificationCode('');
      setNewPassword('');
      setConfirmPassword('');
      setView('reset-password');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process password reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoadDevPreviews = async () => {
    try {
      const res = await apiFetch<{ previews: NotificationLog[] }>('/auth/dev-reset-previews');
      setDevResetPreviews(res.previews);
      setShowDevPreviews(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dev email previews.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: employeeId.trim(),
          verificationCode: verificationCode.trim(),
          newPassword,
          confirmPassword
        })
      });
      setPassword('');
      setVerificationCode('');
      setNewPassword('');
      setConfirmPassword('');
      setShowDevPreviews(false);
      setView('signin');
      setInfoMessage(res.message);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const isSsoMode = authStatus?.authMode === 'sso-oidc';

  return (
    <div className="relative min-h-screen bg-gradient-to-br from-[#f6fafe] via-[#edf4fc] to-[#e2eefb] flex flex-col items-center justify-center px-4 py-6 sm:px-6 overflow-hidden">
      {/* Subtle Light-Blue Wave Accents */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        className="pointer-events-none absolute bottom-0 left-0 w-full h-44 sm:h-56 text-[#cfe2f8]/60"
      >
        <path
          fill="currentColor"
          d="M0,192L60,181.3C120,171,240,149,360,160C480,171,600,213,720,218.7C840,224,960,192,1080,170.7C1200,149,1320,139,1380,133.3L1440,128L1440,320L1380,320C1320,320,1200,320,1080,320C960,320,840,320,720,320C600,320,480,320,360,320C240,320,120,320,60,320L0,320Z"
        />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        className="pointer-events-none absolute bottom-0 left-0 w-full h-32 sm:h-40 text-[#bdd7f5]/45"
      >
        <path
          fill="currentColor"
          d="M0,256L80,240C160,224,320,192,480,197.3C640,203,800,245,960,250.7C1120,256,1280,224,1360,208L1440,192L1440,320L1360,320C1280,320,1120,320,960,320C800,320,640,320,480,320C320,320,160,320,80,320L0,320Z"
        />
      </svg>

      <main className="relative z-10 w-full max-w-[515px] bg-white rounded-2xl border border-[#c7ddf5] shadow-[0_12px_36px_-10px_rgba(15,39,68,0.12)] overflow-hidden">
        {/* Subtle Corporate Accent Line */}
        <div
          className="h-1 w-full bg-gradient-to-r from-[#0f4c81] via-[#1b6bb5] to-[#60a5fa]"
          aria-hidden="true"
        />

        {/* Compact TIEI Corporate Header */}
        <header className="px-6 py-3.5 sm:px-7 sm:py-4 bg-white border-b border-blue-100">
          <div className="flex items-center gap-4">
            <div className="w-[144px] sm:w-[164px] h-[36px] sm:h-[40px] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/TIEI_Logo.png"
                alt="TIEI India Logo"
                className="w-[216px] sm:w-[246px] max-w-none h-auto object-contain select-none"
              />
            </div>
            <div className="h-9 w-px bg-slate-200 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-navy-900 leading-tight">
                DMR Portal
              </h1>
              <p className="text-xs font-medium tracking-wide text-slate-500 mt-0.5">
                General Part Store
              </p>
            </div>
          </div>
        </header>

        <div className="px-6 py-3.5 sm:px-7 sm:py-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 leading-snug"
            >
              {error}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="p-3 rounded-lg bg-blue-50/80 border border-blue-200 text-xs text-navy-900 leading-relaxed"
            >
              {infoMessage}
            </div>
          )}

          {hasExplicitRedirect && currentUser && (
            <div
              role="status"
              className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-2"
            >
              <div>
                Currently signed in as{' '}
                <span className="font-semibold">
                  {currentUser.displayName} ({currentUser.employeeCode})
                </span>
                . To open this DMR request as the intended approver, sign in below with your own
                credentials (your current session will be signed out first).
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  clearFeedback();
                  await logout();
                  resetFormFields();
                  setInfoMessage('Signed out of the previous account. Please sign in to continue.');
                }}
                className="inline-flex items-center px-2.5 py-1 rounded-md border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-900 font-semibold transition-colors disabled:opacity-50"
              >
                Sign out current user
              </button>
            </div>
          )}

          {hasExplicitRedirect && !currentUser && !infoMessage && !error && (
            <div
              role="status"
              className="p-3 rounded-lg bg-blue-50/80 border border-blue-200 text-xs text-navy-900 leading-relaxed"
            >
              Please sign in with your Employee ID and password to open the requested DMR.
            </div>
          )}

          {/* Production SSO Mode (when AUTH_MODE=sso-oidc) */}
          {isSsoMode ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-[15px] font-bold text-navy-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#185fa8]" />
                  Enterprise Single Sign-On
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sign in with your organization&apos;s approved identity provider.
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                <div className="font-semibold text-navy-900">{authStatus?.ssoProvider}</div>
                <p>
                  {authStatus?.productionAuthConnected
                    ? 'Company SSO is configured and ready.'
                    : 'Production SSO sign-in is disabled until IT supplies the tenant issuer URL, client ID, and role claim mapping.'}
                </p>
              </div>
              <button
                type="button"
                disabled={!authStatus?.productionAuthConnected}
                className={PRIMARY_BTN}
              >
                <ShieldCheck className="w-4 h-4" />
                Sign In with Company SSO
              </button>
            </div>
          ) : (
            <>
              {/* VIEW 1: Employee Sign In */}
              {view === 'signin' && (
                <form
                  onSubmit={handleSignIn}
                  className="space-y-3"
                  autoComplete="off"
                  noValidate
                >
                  <div>
                    <h2 className="text-base font-bold text-navy-900 tracking-tight">
                      Employee Sign In
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enter your Employee ID and password to access the portal.                   </p>
                  </div>

                  <div>
                    <label
                      htmlFor="login-employee-id"
                      className="block text-xs font-semibold tracking-wide text-slate-700 mb-1"
                    >
                      Employee ID <span className="text-red-600">*</span>
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="login-employee-id"
                        name="employeeId"
                        type="text"
                        autoComplete="off"
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value)}
                        placeholder="Enter Employee ID"
                        className={`${INPUT_BASE} pl-10 pr-3.5 ${fieldErrors.employeeId
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                          }`}
                      />
                    </div>
                    {fieldErrors.employeeId && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors.employeeId}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold tracking-wide text-slate-700"
                      >
                        Password <span className="text-red-600">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => switchView('forgot-password')}
                        className="text-xs font-semibold text-[#185fa8] hover:text-navy-900 hover:underline focus:outline-none focus:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={`${INPUT_BASE} pl-10 pr-10 ${fieldErrors.password
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                          }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-800 p-1 rounded focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors.password}</p>
                    )}
                  </div>

                  <button type="submit" disabled={submitting} className={PRIMARY_BTN}>
                    {submitting ? 'Signing In...' : 'Sign In'}
                  </button>

                  <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">First time signing in?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTemporaryPassword('');
                        setNewPassword('');
                        setConfirmPassword('');
                        switchView('activate-direct');
                      }}
                      className="font-semibold text-[#185fa8] hover:text-navy-900 hover:underline inline-flex items-center gap-1 focus:outline-none focus:underline"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      First-time Account Activation
                    </button>
                  </div>
                </form>
              )}

              {/* VIEW 2 & 3: First-Time Account Activation */}
              {(view === 'activate-challenge' || view === 'activate-direct') && (
                <form
                  onSubmit={handleActivateSubmit}
                  className="space-y-4"
                  autoComplete="off"
                  noValidate
                >
                  <div>
                    <h2 className="text-[15px] font-bold text-navy-900">
                      First-Time Account Activation
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {view === 'activate-challenge'
                        ? `Welcome, ${activationDisplayName} (${employeeId}). Set your individual password to continue.`
                        : 'Verify your temporary password and set an individual password.'}
                    </p>
                  </div>

                  {view === 'activate-direct' && (
                    <>
                      <div>
                        <label
                          htmlFor="act-employee-id"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Employee ID
                        </label>
                        <div className="relative">
                          <User
                            className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                          <input
                            id="act-employee-id"
                            type="text"
                            autoComplete="off"
                            value={employeeId}
                            onChange={(e) => setEmployeeId(e.target.value)}
                            placeholder="Enter Employee ID"
                            className={`${INPUT_BASE} pl-10 pr-3.5 border-slate-200 bg-slate-50/50 hover:border-slate-300`}
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="act-temp-password"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Temporary Password
                        </label>
                        <div className="relative">
                          <Lock
                            className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                          <input
                            id="act-temp-password"
                            type={showTempPassword ? 'text' : 'password'}
                            autoComplete="off"
                            value={temporaryPassword}
                            onChange={(e) => setTemporaryPassword(e.target.value)}
                            placeholder="Enter your temporary password"
                            className={`${INPUT_BASE} pl-10 pr-10 border-slate-200 bg-slate-50/50 hover:border-slate-300`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowTempPassword((p) => !p)}
                            aria-label={
                              showTempPassword ? 'Hide temporary password' : 'Show temporary password'
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-800 p-1 rounded"
                          >
                            {showTempPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label
                      htmlFor="act-new-password"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      New Individual Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="act-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 chars, letters & numbers"
                        className={`${INPUT_BASE} pl-10 pr-10 ${fieldErrors['newPassword']
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                          }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-800 p-1 rounded"
                      >
                        {showNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors['newPassword'] && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors['newPassword']}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="act-confirm-password"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="act-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className={`${INPUT_BASE} pl-10 pr-10 ${fieldErrors['confirmPassword']
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                          }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-800 p-1 rounded"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors['confirmPassword'] && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors['confirmPassword']}</p>
                    )}
                  </div>

                  <button type="submit" disabled={submitting} className={PRIMARY_BTN}>
                    <ShieldCheck className="w-4 h-4" />
                    {submitting ? 'Activating Account...' : 'Activate Account & Sign In'}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchView('signin')}
                    className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-navy-900 pt-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                  </button>
                </form>
              )}

              {/* VIEW 4: Forgot Password */}
              {view === 'forgot-password' && (
                <form
                  onSubmit={handleForgotPassword}
                  className="space-y-4"
                  autoComplete="off"
                  noValidate
                >
                  <div>
                    <h2 className="text-[15px] font-bold text-navy-900">Forgot Password</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enter your Employee ID to generate a password reset verification code.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="fp-employee-id"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Employee ID
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="fp-employee-id"
                        type="text"
                        autoComplete="off"
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value)}
                        placeholder="Enter Employee ID"
                        className={`${INPUT_BASE} pl-10 pr-3.5 border-slate-200 bg-slate-50/50 hover:border-slate-300`}
                      />
                    </div>
                  </div>

                  <button type="submit" disabled={submitting} className={PRIMARY_BTN}>
                    <Mail className="w-4 h-4" />
                    {submitting ? 'Generating...' : 'Send Reset Verification'}
                  </button>

                  <div className="flex items-center justify-between text-xs pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => switchView('signin')}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-navy-900"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => switchView('reset-password')}
                      className="font-semibold text-[#185fa8] hover:text-navy-900 hover:underline"
                    >
                      Already have a code?
                    </button>
                  </div>
                </form>
              )}

              {/* VIEW 5: Reset Password */}
              {view === 'reset-password' && (
                <form
                  onSubmit={handleResetPassword}
                  className="space-y-4"
                  autoComplete="off"
                  noValidate
                >
                  <div>
                    <h2 className="text-[15px] font-bold text-navy-900">Reset Password</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enter your verification code and set a new individual password.
                    </p>
                  </div>

                  {authStatus?.mockEmployeeAuthEnabled && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600">
                          Local Dev: Inspect reset verification log
                        </span>
                        <button
                          type="button"
                          onClick={handleLoadDevPreviews}
                          className="font-semibold text-[#185fa8] hover:underline"
                        >
                          View Reset Log
                        </button>
                      </div>
                      {showDevPreviews && (
                        <div className="space-y-1.5 max-h-32 overflow-y-auto border-t border-slate-200 pt-2">
                          {devResetPreviews.length === 0 ? (
                            <p className="text-slate-500">No password reset logs yet.</p>
                          ) : (
                            devResetPreviews.map((p) => (
                              <div key={p.id} className="p-2 bg-white border border-slate-200 rounded">
                                <div className="font-semibold text-navy-900">{p.subject}</div>
                                <div className="text-[11px] text-slate-500">
                                  To: {p.recipientEmail}
                                </div>
                                <div className="text-slate-700 mt-1">{p.messageBody}</div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="rp-employee-id"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Employee ID
                    </label>
                    <div className="relative">
                      <User
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="rp-employee-id"
                        type="text"
                        autoComplete="off"
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value)}
                        className={`${INPUT_BASE} pl-10 pr-3.5 border-slate-200 bg-slate-50/50 hover:border-slate-300`}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="rp-code"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Verification Code
                    </label>
                    <div className="relative">
                      <KeyRound
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="rp-code"
                        type="text"
                        autoComplete="off"
                        value={verificationCode}
                        onChange={(e) => setVerificationCode(e.target.value)}
                        placeholder="Enter 8-character code"
                        className={`${INPUT_BASE} pl-10 pr-3.5 font-mono uppercase border-slate-200 bg-slate-50/50 hover:border-slate-300`}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="rp-new-password"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="rp-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 chars, letters & numbers"
                        className={`${INPUT_BASE} pl-10 pr-10 ${fieldErrors['newPassword']
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                          }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-800 p-1 rounded"
                      >
                        {showNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors['newPassword'] && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors['newPassword']}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="rp-confirm-password"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="rp-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className={`${INPUT_BASE} pl-10 pr-10 ${fieldErrors['confirmPassword']
                          ? 'border-red-400 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                          }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-navy-800 p-1 rounded"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors['confirmPassword'] && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors['confirmPassword']}</p>
                    )}
                  </div>

                  <button type="submit" disabled={submitting} className={PRIMARY_BTN}>
                    <KeyRound className="w-4 h-4" />
                    {submitting ? 'Resetting Password...' : 'Reset Password'}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchView('signin')}
                    className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-navy-900 pt-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        {/* Compact Footer Strip */}
        <footer className="bg-slate-50 border-t border-blue-100/90 px-6 py-2.5 sm:px-7 text-center text-[11px] font-medium tracking-wide text-slate-500">
          GPS Design Modification Request
        </footer>
      </main>
    </div>
  );
};
