import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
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

export const LoginPage: React.FC = () => {
  const { currentUser, loginWithCredentials, activateAccount } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const signedOut = Boolean((location.state as { signedOut?: boolean } | null)?.signedOut);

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
    if (currentUser) {
      navigate('/dashboard', { replace: true });
      return;
    }

    resetFormFields();
    setView('signin');
    setError(null);
    setFieldErrors({});
    setInfoMessage(signedOut ? 'You have signed out safely.' : null);

    apiFetch<AuthStatusResponse>('/auth/status')
      .then((res) => setAuthStatus(res))
      .catch(() => undefined);
  }, [currentUser, navigate, signedOut]);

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
      navigate('/dashboard', { replace: true });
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
      navigate('/dashboard', { replace: true });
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
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-slate-900 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full bg-white rounded-xl shadow-2xl border border-slate-200/80 overflow-hidden">
        {/* Corporate Deep Navy Header */}
        <div className="bg-navy-900 px-6 py-6 text-white border-b border-navy-800">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-white/10 ring-1 ring-white/15 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 text-blue-200" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">
                Standard Form Ref: DMR1213
              </div>
              <h1 className="text-lg font-bold tracking-tight leading-snug mt-0.5 text-white">
                GPS Part Spec Change &amp; Change Point Information Sheet
              </h1>
            </div>
          </div>
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 leading-snug"
            >
              {error}
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-navy-900 leading-relaxed"
            >
              {infoMessage}
            </div>
          )}

          {/* Production SSO Mode (when AUTH_MODE=sso-oidc) */}
          {isSsoMode ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-navy-700" />
                  Enterprise Single Sign-On
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Sign in with your organization&apos;s approved identity provider.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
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
                className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
                  className="space-y-4"
                  autoComplete="off"
                  noValidate
                >
                  <div>
                    <h2 className="text-base font-bold text-navy-900">Employee Sign In</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enter your Employee ID and password to access the portal.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="login-employee-id"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      Employee ID <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="login-employee-id"
                      name="employeeId"
                      type="text"
                      autoComplete="off"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      placeholder="Enter Employee ID"
                      className={`w-full h-10 rounded-lg border px-3.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                        fieldErrors.employeeId
                          ? 'border-red-500 bg-red-50/50'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                    {fieldErrors.employeeId && (
                      <p className="text-xs text-red-700 mt-1">{fieldErrors.employeeId}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                      >
                        Password <span className="text-red-600">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => switchView('forgot-password')}
                        className="text-xs font-semibold text-navy-700 hover:text-navy-900 hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={`w-full h-10 rounded-lg border pl-3.5 pr-10 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                          fieldErrors.password
                            ? 'border-red-500 bg-red-50/50'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-2.5 text-slate-500 hover:text-navy-800 p-0.5 rounded"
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

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
                  >
                    <Lock className="w-4 h-4" />
                    {submitting ? 'Signing In...' : 'Sign In'}
                  </button>

                  <div className="pt-3.5 border-t border-slate-200 flex items-center justify-between text-xs">
                    <span className="text-slate-600">First time signing in?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTemporaryPassword('');
                        setNewPassword('');
                        setConfirmPassword('');
                        switchView('activate-direct');
                      }}
                      className="font-semibold text-navy-700 hover:text-navy-900 hover:underline inline-flex items-center gap-1"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      First-time account activation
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
                    <h2 className="text-base font-bold text-navy-900">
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
                          className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                        >
                          Employee ID
                        </label>
                        <input
                          id="act-employee-id"
                          type="text"
                          autoComplete="off"
                          value={employeeId}
                          onChange={(e) => setEmployeeId(e.target.value)}
                          placeholder="Enter Employee ID"
                          className="w-full h-10 rounded-lg border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="act-temp-password"
                          className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                        >
                          Temporary Password
                        </label>
                        <div className="relative">
                          <input
                            id="act-temp-password"
                            type={showTempPassword ? 'text' : 'password'}
                            autoComplete="off"
                            value={temporaryPassword}
                            onChange={(e) => setTemporaryPassword(e.target.value)}
                            placeholder="Enter your temporary password"
                            className="w-full h-10 rounded-lg border border-slate-300 pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTempPassword((p) => !p)}
                            aria-label={
                              showTempPassword ? 'Hide temporary password' : 'Show temporary password'
                            }
                            className="absolute right-2.5 top-2.5 text-slate-500 hover:text-navy-800 p-0.5"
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
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      New Individual Password
                    </label>
                    <div className="relative">
                      <input
                        id="act-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 chars, letters & numbers"
                        className={`w-full h-10 rounded-lg border pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                          fieldErrors['newPassword'] ? 'border-red-500 bg-red-50' : 'border-slate-300'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-2.5 text-slate-500 hover:text-navy-800 p-0.5"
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
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        id="act-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className={`w-full h-10 rounded-lg border pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                          fieldErrors['confirmPassword']
                            ? 'border-red-500 bg-red-50'
                            : 'border-slate-300'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute right-2.5 top-2.5 text-slate-500 hover:text-navy-800 p-0.5"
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

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {submitting ? 'Activating Account...' : 'Activate Account & Sign In'}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchView('signin')}
                    className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-navy-900"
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
                    <h2 className="text-base font-bold text-navy-900">Forgot Password</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enter your Employee ID to generate a password reset verification code.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="fp-employee-id"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      Employee ID
                    </label>
                    <input
                      id="fp-employee-id"
                      type="text"
                      autoComplete="off"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      placeholder="Enter Employee ID"
                      className="w-full h-10 rounded-lg border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    <Mail className="w-4 h-4" />
                    {submitting ? 'Generating...' : 'Send Reset Verification'}
                  </button>

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200">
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
                      className="font-semibold text-navy-700 hover:underline"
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
                    <h2 className="text-base font-bold text-navy-900">Reset Password</h2>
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
                          className="font-semibold text-navy-700 hover:underline"
                        >
                          View Reset Log
                        </button>
                      </div>
                      {showDevPreviews && (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto border-t border-slate-200 pt-2">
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
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      Employee ID
                    </label>
                    <input
                      id="rp-employee-id"
                      type="text"
                      autoComplete="off"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      className="w-full h-10 rounded-lg border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="rp-code"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      Verification Code
                    </label>
                    <input
                      id="rp-code"
                      type="text"
                      autoComplete="off"
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      placeholder="Enter 8-character code"
                      className="w-full h-10 rounded-lg border border-slate-300 px-3.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="rp-new-password"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        id="rp-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 chars, letters & numbers"
                        className={`w-full h-10 rounded-lg border pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                          fieldErrors['newPassword'] ? 'border-red-500 bg-red-50' : 'border-slate-300'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-2.5 text-slate-500 hover:text-navy-800 p-0.5"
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
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-700 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        id="rp-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className={`w-full h-10 rounded-lg border pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600/20 focus:border-navy-600 ${
                          fieldErrors['confirmPassword']
                            ? 'border-red-500 bg-red-50'
                            : 'border-slate-300'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute right-2.5 top-2.5 text-slate-500 hover:text-navy-800 p-0.5"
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

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-navy-800 hover:bg-navy-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4" />
                    {submitting ? 'Resetting Password...' : 'Reset Password'}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchView('signin')}
                    className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-navy-900"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        {/* Clean Development / Auth Separation Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-3 flex items-center justify-between text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <BadgeCheck className="w-3.5 h-3.5 text-navy-600" />
            {authStatus?.productionAuthConnected
              ? 'Enterprise SSO Connected'
              : 'Local Development Authentication'}
          </span>
          <span>DMR1213 Portal</span>
        </div>
      </div>
    </div>
  );
};
