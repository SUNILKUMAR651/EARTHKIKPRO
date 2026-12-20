import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Mail,
  MessageSquareCode,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  loginWithGoogle,
  resetPhoneRecaptcha,
  sendPhoneOTP,
  verifyPhoneOTP,
} from '../lib/firebase.ts';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import {
  classifyFirebaseAuthError,
  sanitizeIndianPhoneDigits,
  validateIndianMobile,
  validateOtpCode,
  type FirebaseErrorCategory,
} from '../utils/phoneAuth.ts';
import type { Organization, UserProfile } from '../types/app.ts';

interface AuthGateProps {
  needsBootstrap: boolean;
  orgName: string;
  orgTagline: string;
  initialError?: string | null;
  onAuthenticated: (profile: UserProfile, organization?: Organization) => void;
}

type AuthMode = 'bootstrap' | 'login' | 'register' | 'forgot' | 'reset';
type LoginTab = 'phone' | 'email';

export const AuthGate: React.FC<AuthGateProps> = ({
  needsBootstrap,
  orgName,
  orgTagline,
  initialError,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>(needsBootstrap ? 'bootstrap' : 'login');
  const [loginTab, setLoginTab] = useState<LoginTab>('email');

  // Email & password state
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState(orgName || 'Earthpuls');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Indian Mobile (+91) OTP state
  const [phoneDigits, setPhoneDigits] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpSentE164, setOtpSentE164] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState(0);

  // Request status state
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError || null);
  const [errorCategory, setErrorCategory] = useState<FirebaseErrorCategory | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    setMode((prev) => {
      if (needsBootstrap && prev === 'login') return 'bootstrap';
      if (!needsBootstrap && prev === 'bootstrap') return 'login';
      return prev;
    });
  }, [needsBootstrap]);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';

  const clearError = () => {
    setError(null);
    setErrorCategory(null);
  };

  const applyFirebaseError = (err: unknown) => {
    const details = classifyFirebaseAuthError(err);
    setError(details.message);
    setErrorCategory(details.category);
  };

  const handleCopyHostname = async () => {
    if (!currentHostname || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = window.setInterval(() => {
      setResendTimer((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendTimer]);

  useEffect(() => {
    return () => {
      resetPhoneRecaptcha();
    };
  }, []);

  const exchangeFirebaseIdToken = async (idToken: string, isBootstrap: boolean) => {
    if (isBootstrap) {
      const res = await apiFetch<{ token: string; profile: UserProfile; organization?: Organization }>(
        '/api/auth/bootstrap-google',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ organizationName }),
        },
      );
      setSessionToken(res.token);
      onAuthenticated(res.profile, res.organization);
      return;
    }

    const res = await apiFetch<{ token: string; profile: UserProfile; organization?: Organization }>(
      '/api/auth/firebase-session',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      },
    );
    setSessionToken(res.token);
    onAuthenticated(res.profile, res.organization);
  };

  const handleGoogleSignIn = async () => {
    clearError();
    setInfo(null);
    setGoogleBusy(true);
    try {
      const user = await loginWithGoogle();
      const idToken = await user.getIdToken();
      await exchangeFirebaseIdToken(idToken, mode === 'bootstrap');
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setInfo(null);

    const check = validateIndianMobile(phoneDigits);
    if (!check.valid) {
      setError(check.error || 'Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      await sendPhoneOTP(check.e164);
      setOtpSentTo(check.formatted);
      setOtpSentE164(check.e164);
      setOtpCode('');
      setResendTimer(30);
      setInfo(`A 6-digit verification code has been sent via SMS to ${check.formatted}.`);
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpSentE164 || resendTimer > 0 || submitting) return;
    clearError();
    setInfo(null);
    setSubmitting(true);
    try {
      resetPhoneRecaptcha();
      await sendPhoneOTP(otpSentE164);
      setResendTimer(30);
      setInfo(`A fresh 6-digit OTP has been resent to ${otpSentTo}.`);
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setInfo(null);

    const check = validateOtpCode(otpCode);
    if (!check.valid) {
      setError(check.error || 'Please enter the 6-digit OTP code.');
      return;
    }

    setSubmitting(true);
    try {
      const user = await verifyPhoneOTP(check.clean);
      const idToken = await user.getIdToken();
      await exchangeFirebaseIdToken(idToken, false);
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);

    try {
      if (mode === 'bootstrap') {
        const res = await apiFetch<{ token: string; profile: UserProfile; organization?: Organization }>(
          '/api/auth/bootstrap',
          {
            method: 'POST',
            body: JSON.stringify({ fullName, email, password, organizationName }),
          },
        );
        setSessionToken(res.token);
        onAuthenticated(res.profile, res.organization);
      } else if (mode === 'login') {
        const res = await apiFetch<{ token: string; profile: UserProfile; organization?: Organization }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email: email.trim().toLowerCase(), password, rememberMe }),
          },
        );
        setSessionToken(res.token);
        onAuthenticated(res.profile, res.organization);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; profile: UserProfile; organization?: Organization }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              fullName,
              email,
              password,
              inviteToken: inviteToken.trim() || undefined,
            }),
          },
        );
        setSessionToken(res.token);
        onAuthenticated(res.profile, res.organization);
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
        setLoginTab('email');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const isBusy = submitting || googleBusy;
  const formattedPreview =
    phoneDigits.length > 5
      ? `${phoneDigits.slice(0, 5)} ${phoneDigits.slice(5)}`
      : phoneDigits;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex flex-col-reverse lg:flex-row">
      {/* Left Enterprise Overview Column (below login card on mobile, left panel on desktop) */}
      <div className="lg:w-[46%] bg-slate-900 text-slate-100 p-8 lg:p-14 flex flex-col justify-between border-t lg:border-t-0 lg:border-r border-slate-800">
        <div>
          <div className="hidden lg:flex items-center gap-3 mb-12">
            <div className="w-9 h-9 rounded-lg bg-[#0D9488] flex items-center justify-center text-white">
              <Layers className="w-5 h-5" />
            </div>
            <span className="text-xl font-bold tracking-tight text-white">{orgName}</span>
          </div>

          <h1 className="text-2xl lg:text-4xl font-bold tracking-tight text-white leading-tight max-w-md [text-wrap:balance]">
            Enterprise AI MCQ Formatting, Solving &amp; Exam Publishing
          </h1>
          <p className="mt-4 text-slate-400 text-sm lg:text-base leading-relaxed max-w-md">
            {orgTagline}. Built for coaching institutes, academic publishers, and exam preparation teams processing Hindi, English, and bilingual question banks at scale.
          </p>

          <dl className="mt-8 lg:mt-10 space-y-5 border-t border-slate-800 pt-8 max-w-md">
            <div>
              <dt className="text-sm font-semibold text-white">Book PDF &amp; Topic Image MCQ Generator</dt>
              <dd className="text-sm text-slate-400 mt-1">
                Upload book chapters or topic photos, generate exact MCQ counts on demand, edit inline, and export cleanly to Hindi-ready PDF, Word, and Excel.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-white">Hindi, English &amp; KaTeX Math Precision</dt>
              <dd className="text-sm text-slate-400 mt-1">
                Preserves original numbering (1., Q1., प्रश्न 1, 374.), validates missing options, and renders LaTeX equations cleanly.
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-white">Fast Sign-In with Gmail &amp; Indian Mobile (+91) OTP</dt>
              <dd className="text-sm text-slate-400 mt-1">
                Sign in instantly using your Google account or verify your Indian mobile number with SMS OTP.
              </dd>
            </div>
          </dl>
        </div>

        <p className="text-xs text-slate-500 mt-12">
          Firebase Auth · PostgreSQL-backed workspace · Role-based access control
        </p>
      </div>

      {/* Right Authentication Form Column (first above the fold on mobile) */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8 lg:p-14">
        <div className="w-full max-w-md bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xs">
          {/* Compact Mobile Brand Header */}
          <div className="flex lg:hidden items-center gap-2.5 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="w-8 h-8 rounded-lg bg-[#0D9488] flex items-center justify-center text-white">
              <Layers className="w-4 h-4" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">{orgName}</span>
          </div>
          {/* Header */}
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
                {mode === 'login' && 'Sign in to Earthpuls'}
                {mode === 'register' && 'Create team account'}
                {mode === 'forgot' && 'Reset your password'}
                {mode === 'reset' && 'Set a new password'}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                {mode === 'login' && 'Continue with Google (Gmail), Indian Mobile (+91) OTP, or work email.'}
                {mode === 'register' && 'Register as a member or paste an administrator invitation token.'}
                {mode === 'forgot' && 'Enter your email address to request a password reset.'}
                {mode === 'reset' && 'Enter the reset token and choose a strong password.'}
              </p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs sm:text-sm text-red-700 dark:text-red-300 leading-relaxed space-y-2.5"
            >
              <p>{error}</p>

              {errorCategory === 'unauthorized-domain' && currentHostname && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-red-200 dark:border-red-900/60 px-2.5 py-2">
                  <code className="text-[11px] font-mono text-slate-800 dark:text-slate-200 truncate">
                    {currentHostname}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyHostname()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-semibold shrink-0 cursor-pointer"
                  >
                    {copiedDomain ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedDomain ? 'Copied' : 'Copy Domain'}</span>
                  </button>
                </div>
              )}

              {(errorCategory === 'unauthorized-domain' ||
                errorCategory === 'sms-region-disabled' ||
                errorCategory === 'phone-provider-disabled' ||
                errorCategory === 'billing-required' ||
                errorCategory === 'quota-exceeded') &&
                mode === 'login' && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
                    {errorCategory !== 'unauthorized-domain' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleGoogleSignIn()}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-60"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>Continue with Google (Gmail)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        clearError();
                        setLoginTab('email');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Use Email &amp; Password instead</span>
                    </button>
                  </div>
                )}
            </div>
          )}

          {info && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {/* Primary Google (Gmail) Sign-In CTA for Login / Register / Bootstrap */}
          {(mode === 'login' || mode === 'register' || mode === 'bootstrap') && (
            <div className="mb-5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-60 text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                {googleBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0D9488]" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                )}
                <span>
                  {googleBusy
                    ? 'Connecting to Google...'
                    : mode === 'bootstrap'
                      ? 'Initialize Super Admin with Google'
                      : 'Continue with Google (Gmail)'}
                </span>
              </button>

              <div className="mt-5 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs font-medium text-slate-500">or sign in with</span>
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          )}

          {/* Clean Tab Switcher for Login Mode: Indian Mobile OTP (+91) vs Email & Password */}
          {mode === 'login' && (
            <div
              role="tablist"
              aria-label="Sign-in method"
              className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 mb-5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={loginTab === 'email'}
                onClick={() => {
                  setLoginTab('email');
                  clearError();
                  setInfo(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  loginTab === 'email'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Mail className="w-3.5 h-3.5 text-[#0D9488]" />
                <span>Email &amp; Password</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginTab === 'phone'}
                onClick={() => {
                  setLoginTab('phone');
                  clearError();
                  setInfo(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  loginTab === 'phone'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Phone className="w-3.5 h-3.5 text-[#0D9488]" />
                <span>Mobile OTP (+91)</span>
              </button>
            </div>
          )}

          {/* INDIAN MOBILE NUMBER (+91) OTP FLOW */}
          {mode === 'login' && loginTab === 'phone' ? (
            !otpSentTo ? (
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label
                    htmlFor="auth-phone-in"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Indian Mobile Number
                  </label>
                  <div className="flex rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus-within:ring-2 focus-within:ring-teal-600 focus-within:border-transparent overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900/60 border-r border-slate-200 dark:border-slate-700 flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200 select-none shrink-0">
                      <span className="text-[11px] font-bold tracking-wide text-[#0D9488]">IN</span>
                      <span className="font-mono">+91</span>
                    </div>
                    <input
                      id="auth-phone-in"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      required
                      value={formattedPreview}
                      onChange={(e) => {
                        setError(null);
                        setPhoneDigits(sanitizeIndianPhoneDigits(e.target.value));
                      }}
                      placeholder="98765 43210"
                      maxLength={11}
                      className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-slate-900 dark:text-slate-100 text-sm font-mono tracking-wide focus:outline-none"
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    We will send a 6-digit SMS verification code to your +91 mobile number.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isBusy || phoneDigits.length < 10}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-teal-700 disabled:opacity-55 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending OTP...</span>
                    </>
                  ) : (
                    <>
                      <span>Send OTP</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                  <div className="text-slate-600 dark:text-slate-300">
                    OTP sent to{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {otpSentTo}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOtpSentTo(null);
                      setOtpSentE164(null);
                      setOtpCode('');
                      setError(null);
                      setInfo(null);
                      resetPhoneRecaptcha();
                    }}
                    className="text-[#0D9488] hover:underline font-semibold cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="auth-otp-code"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Enter 6-Digit OTP
                  </label>
                  <div className="relative">
                    <MessageSquareCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-otp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => {
                        setError(null);
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      }}
                      placeholder="123456"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-base font-mono tracking-[0.35em] focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isBusy || otpCode.length !== 6}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-teal-700 disabled:opacity-55 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying OTP...</span>
                    </>
                  ) : (
                    <>
                      <span>Verify OTP &amp; Sign In</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <span>Didn&apos;t receive the SMS?</span>
                  <button
                    type="button"
                    disabled={resendTimer > 0 || isBusy}
                    onClick={() => void handleResendOtp()}
                    className="inline-flex items-center gap-1 font-semibold text-[#0D9488] disabled:text-slate-400 hover:underline cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}</span>
                  </button>
                </div>
              </form>
            )
          ) : (
            /* EMAIL & PASSWORD / REGISTER / BOOTSTRAP / RESET FORM */
            <form onSubmit={handleEmailFormSubmit} className="space-y-4">
              {mode === 'bootstrap' && (
                <div>
                  <label
                    htmlFor="auth-org"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Organization / Brand Name
                  </label>
                  <input
                    id="auth-org"
                    type="text"
                    required
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    placeholder="Earthpuls"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              )}

              {(mode === 'bootstrap' || mode === 'register') && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Sunil Kumar"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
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
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>
              )}

              {mode === 'reset' && (
                <div>
                  <label
                    htmlFor="auth-reset-token"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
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
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    {mode === 'reset' ? 'New Password (min 8 characters)' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'login' ? 1 : 8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'login' ? 'Enter password' : 'Minimum 8 characters'}
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-invite"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Invitation Token (Optional)
                  </label>
                  <input
                    id="auth-invite"
                    type="text"
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    placeholder="Leave blank for standard Member registration"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                    className="text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={isBusy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-teal-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
          )}

          {/* Invisible reCAPTCHA container required by Firebase Phone Auth */}
          <div id="recaptcha-container" />

          {/* Footer mode links */}
          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-center text-sm text-slate-600 dark:text-slate-400 space-x-3">
            {mode === 'login' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfo(null);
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
                  setInfo(null);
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
