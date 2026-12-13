import React, { useState } from 'react';
import { Layers, Lock, Mail, ShieldCheck, UserPlus, ArrowRight, KeyRound, CheckCircle2 } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase.ts';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import type { UserProfile } from '../types/app.ts';

interface AuthGateProps {
  needsBootstrap: boolean;
  orgName: string;
  orgTagline: string;
  onAuthenticated: (profile: UserProfile) => void;
}

type AuthMode = 'bootstrap' | 'login' | 'register' | 'forgot' | 'reset';

export const AuthGate: React.FC<AuthGateProps> = ({
  needsBootstrap,
  orgName,
  orgTagline,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>(needsBootstrap ? 'bootstrap' : 'login');
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState(orgName || 'Earthpuls');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);

    try {
      if (mode === 'bootstrap') {
        const res = await apiFetch<{ token: string; profile: UserProfile }>('/api/auth/bootstrap', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password, organizationName }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.profile);
      } else if (mode === 'login') {
        const res = await apiFetch<{ token: string; profile: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password, rememberMe }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.profile);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; profile: UserProfile }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            email,
            password,
            inviteToken: inviteToken.trim() || undefined,
          }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.profile);
      } else if (mode === 'forgot') {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfo(res.message);
      } else if (mode === 'reset') {
        const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword: password }),
        });
        setInfo(res.message);
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      if (mode === 'bootstrap') {
        const res = await apiFetch<{ token: string; profile: UserProfile }>('/api/auth/bootstrap-google', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ organizationName }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.profile);
      } else {
        const res = await apiFetch<{ profile: UserProfile }>('/api/auth/me', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        onAuthenticated(res.profile);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex flex-col lg:flex-row">
      {/* Left Enterprise Overview Column */}
      <div className="lg:w-[46%] bg-slate-900 text-slate-100 p-8 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800">
        <div>
          <div className="flex items-center gap-3 mb-12">
            <div className="w-9 h-9 rounded-lg bg-[#0D9488] flex items-center justify-center text-white">
              <Layers className="w-5 h-5" />
            </div>
            <span className="text-xl font-bold tracking-tight text-white">{orgName}</span>
          </div>

          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight max-w-md [text-wrap:balance]">
            Enterprise AI MCQ Formatting, Solving & Exam Publishing
          </h1>
          <p className="mt-4 text-slate-400 text-base leading-relaxed max-w-md">
            {orgTagline}. Built for coaching institutes, academic publishers, and exam preparation teams processing Hindi, English, and bilingual question banks at scale.
          </p>

          <dl className="mt-10 space-y-5 border-t border-slate-800 pt-8 max-w-md">
            <div>
              <dt className="text-sm font-semibold text-white">Reliable Background Batch Processing</dt>
              <dd className="text-sm text-slate-400 mt-1">
                Queue hundreds of MCQs with per-question status checkpoints, automatic exponential retry, and failed-only recovery.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-white">Hindi, English & KaTeX Math Precision</dt>
              <dd className="text-sm text-slate-400 mt-1">
                Preserves original numbering (1., Q1., प्रश्न 1, 374.), validates missing options, and renders LaTeX equations cleanly.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-white">PDF Extraction, Review Center & 8-Format Exports</dt>
              <dd className="text-sm text-slate-400 mt-1">
                Extract scanned or digital exam papers, verify answers side-by-side, and export to PDF, DOCX, XLSX, CSV, JSON, Markdown, TXT, and HTML.
              </dd>
            </div>
          </dl>
        </div>

        <p className="text-xs text-slate-500 mt-12">
          PostgreSQL-backed workspace · Role-based access control · Server-side AI orchestration
        </p>
      </div>

      {/* Right Authentication Form Column */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-14">
        <div className="w-full max-w-md">
          {mode === 'bootstrap' ? (
            <div className="mb-6">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-400 mb-2">
                <ShieldCheck className="w-4 h-4" />
                <span>Initial Workspace Bootstrap</span>
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                Initialize Super Admin Account
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                Create the primary administrator account to lock workspace setup and enable team management.
              </p>
            </div>
          ) : (
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                {mode === 'login' && 'Sign in to workspace'}
                {mode === 'register' && 'Create team account'}
                {mode === 'forgot' && 'Reset your password'}
                {mode === 'reset' && 'Set a new password'}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                {mode === 'login' && 'Access your batches, question bank, and review queue.'}
                {mode === 'register' && 'Register as a member or paste an administrator invitation token.'}
                {mode === 'forgot' && 'Enter your email address to request a password reset.'}
                {mode === 'reset' && 'Enter the reset token and choose a strong password.'}
              </p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {info && (
            <div className="mb-5 p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'bootstrap' && (
              <div>
                <label htmlFor="auth-org" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Organization / Brand Name
                </label>
                <input
                  id="auth-org"
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Earthpuls"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            {(mode === 'bootstrap' || mode === 'register') && (
              <div>
                <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Sunil Kumar"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            {mode !== 'reset' && (
              <div>
                <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <div>
                <label htmlFor="auth-reset-token" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Reset Token
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-reset-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste reset token"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {mode === 'reset' ? 'New Password (min 8 characters)' : 'Password'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'login' ? 'Enter password' : 'Minimum 8 characters'}
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label htmlFor="auth-invite" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Invitation Token (Optional)
                </label>
                <input
                  id="auth-invite"
                  type="text"
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Leave blank for standard Member registration"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            {mode === 'login' && (
              <div className="flex items-center justify-between text-sm">
                <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('forgot');
                  }}
                  className="text-teal-700 dark:text-teal-400 hover:underline font-medium"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>
                {submitting
                  ? 'Please wait...'
                  : mode === 'bootstrap'
                    ? 'Create Super Admin & Enter Workspace'
                    : mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                        ? 'Create Account'
                        : mode === 'forgot'
                          ? 'Request Password Reset'
                          : 'Update Password'}
              </span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          {(mode === 'bootstrap' || mode === 'login' || mode === 'register') && (
            <>
              <div className="my-5 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-500">or continue with</span>
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 text-slate-800 dark:text-slate-100 font-medium text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                <span>
                  {mode === 'bootstrap' ? 'Initialize Super Admin with Google' : 'Sign in with Google'}
                </span>
              </button>
            </>
          )}

          <div className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400 space-x-3">
            {mode === 'login' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('register');
                }}
                className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-400 font-medium hover:underline cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Create an account or accept invite</span>
              </button>
            )}
            {(mode === 'register' || mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('login');
                }}
                className="text-teal-700 dark:text-teal-400 font-medium hover:underline cursor-pointer"
              >
                Back to Sign In
              </button>
            )}
            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => setMode('reset')}
                className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
              >
                Have a reset token?
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
