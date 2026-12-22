import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  AlertCircle,
  MailCheck,
  Check,
} from 'lucide-react';
import { HipeOrb } from './HipeOrb.tsx';

export type AuthViewMode = 'signup' | 'login' | 'forgot';

interface AuthPageProps {
  mode: AuthViewMode;
  onChangeMode: (mode: AuthViewMode) => void;
  onBackToLanding: () => void;
  onEmailSignUp: (input: { fullName: string; email: string; password: string }) => Promise<void>;
  onEmailSignIn: (input: { email: string; password: string }) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onOpenLegal: (doc: 'terms' | 'privacy') => void;
  isSubmitting: boolean;
  externalError: string | null;
  onClearError: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function evaluatePasswordStrength(password: string) {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const label =
    score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : score === 4 ? 'Strong' : 'Very strong';
  const barColor =
    score <= 1
      ? 'bg-rose-500'
      : score === 2
        ? 'bg-amber-500'
        : score === 3
          ? 'bg-yellow-400'
          : score === 4
            ? 'bg-blue-500'
            : 'bg-emerald-500';
  const meetsMinimum = checks.length && checks.upper && checks.lower && checks.number && checks.symbol;
  return { checks, score, label, barColor, meetsMinimum };
}

export const AuthPage: React.FC<AuthPageProps> = ({
  mode,
  onChangeMode,
  onBackToLanding,
  onEmailSignUp,
  onEmailSignIn,
  onPasswordReset,
  onGoogleSignIn,
  onOpenLegal,
  isSubmitting,
  externalError,
  onClearError,
}) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const displayError = localError || externalError;

  const switchMode = (next: AuthViewMode) => {
    setLocalError(null);
    setResetSentTo(null);
    onClearError();
    onChangeMode(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      try {
        await onPasswordReset(trimmedEmail);
        setResetSentTo(trimmedEmail);
      } catch {
        // Error surfaced by parent state
      }
      return;
    }

    if (mode === 'signup') {
      const cleanName = fullName.trim();
      if (cleanName.length < 2) {
        setLocalError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (!strength.meetsMinimum) {
        setLocalError(
          'Password must be at least 8 characters and include uppercase, lowercase, a number, and a symbol.'
        );
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      if (!acceptedTerms) {
        setLocalError('Please accept the Terms of Service and Privacy Policy to create your account.');
        return;
      }
      try {
        await onEmailSignUp({ fullName: cleanName, email: trimmedEmail, password });
      } catch {
        // Error surfaced by parent state
      }
      return;
    }

    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }
    try {
      await onEmailSignIn({ email: trimmedEmail, password });
    } catch {
      // Error surfaced by parent state
    }
  };

  return (
    <div className="min-h-screen bg-[#060609] text-neutral-100 flex flex-col relative overflow-x-hidden">
      {/* Subtle ambient background lighting */}
      <div className="fixed inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.14),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(37,99,235,0.1),_transparent_50%)]" />

      <header className="relative z-10 h-16 px-5 md:px-8 max-w-6xl w-full mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToLanding}
          className="inline-flex items-center gap-2 text-xs md:text-sm font-medium text-neutral-400 hover:text-neutral-100 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Hipe</span>
        </button>

        <div className="flex items-center gap-2">
          <HipeOrb size="sm" state="idle" showHalo={false} />
          <span className="text-base font-bold tracking-tight text-neutral-100">Hipe</span>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md rounded-2xl bg-[#0c0c12]/95 border border-neutral-800/90 p-6 md:p-8 shadow-2xl shadow-black/60 space-y-6">
          {/* Header */}
          <div className="space-y-1.5 text-center">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-50">
              {mode === 'signup'
                ? 'Create your Hipe account'
                : mode === 'login'
                  ? 'Welcome back to Hipe'
                  : 'Reset your password'}
            </h1>
            <p className="text-sm text-neutral-400">
              {mode === 'signup'
                ? 'Set up your private AI workspace and Memory Vault.'
                : mode === 'login'
                  ? 'Sign in to access your conversations and memories.'
                  : 'Enter your account email and we will send a reset link.'}
            </p>
          </div>

          {/* Mode Switcher */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-950 border border-neutral-800/90">
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-neutral-800 text-neutral-100'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-neutral-800 text-neutral-100'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Sign In
              </button>
            </div>
          )}

          {/* Error Notice */}
          {displayError && (
            <div
              className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/70 text-rose-200 text-xs flex items-start gap-2.5 leading-relaxed"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1 min-w-0">
                <p>{displayError}</p>
                {displayError.includes('not yet enabled in Firebase Authentication') && mode !== 'forgot' && (
                  <button
                    type="button"
                    onClick={onGoogleSignIn}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-100 font-medium transition-colors cursor-pointer"
                  >
                    <span>Use Continue with Google instead</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Password Reset Success */}
          {mode === 'forgot' && resetSentTo ? (
            <div className="space-y-4 py-2 text-center">
              <div className="w-12 h-12 rounded-2xl bg-emerald-950/60 border border-emerald-800/70 mx-auto flex items-center justify-center">
                <MailCheck className="w-6 h-6 text-emerald-400" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-neutral-100">Check your inbox</h2>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  If an account exists for <span className="text-neutral-200 font-medium">{resetSentTo}</span>, a password reset link has been sent.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                Return to Sign In
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {mode === 'signup' && (
                  <div className="space-y-1.5">
                    <label htmlFor="auth-fullname" className="block text-xs font-medium text-neutral-300">
                      Full name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      autoComplete="name"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/70 transition-colors"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-neutral-300">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/70 transition-colors"
                  />
                </div>

                {mode !== 'forgot' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="auth-password" className="block text-xs font-medium text-neutral-300">
                        Password
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs text-violet-400 hover:text-violet-300 transition-colors cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'signup' ? 'Create a strong password' : 'Enter your password'}
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/70 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-neutral-200 transition-colors cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {mode === 'signup' && password.length > 0 && (
                      <div className="pt-1.5 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-neutral-400">Password strength</span>
                          <span className="font-medium text-neutral-200">{strength.label}</span>
                        </div>
                        <div className="grid grid-cols-5 gap-1 h-1">
                          {[1, 2, 3, 4, 5].map((i) => (
                            <span
                              key={i}
                              className={`rounded-full transition-colors ${
                                strength.score >= i ? strength.barColor : 'bg-neutral-800'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                          {[
                            { ok: strength.checks.length, label: '8+ characters' },
                            { ok: strength.checks.upper, label: 'Uppercase letter' },
                            { ok: strength.checks.lower, label: 'Lowercase letter' },
                            { ok: strength.checks.number, label: 'Number' },
                            { ok: strength.checks.symbol, label: 'Symbol (!@#$...)' },
                          ].map((rule) => (
                            <div
                              key={rule.label}
                              className={`flex items-center gap-1.5 ${
                                rule.ok ? 'text-emerald-400' : 'text-neutral-500'
                              }`}
                            >
                              {rule.ok ? (
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                              ) : (
                                <span className="w-3 h-3 rounded-full border border-neutral-700 shrink-0" />
                              )}
                              <span>{rule.label}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {mode === 'signup' && (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor="auth-confirm" className="block text-xs font-medium text-neutral-300">
                        Confirm password
                      </label>
                      <div className="relative">
                        <input
                          id="auth-confirm"
                          type={showConfirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your password"
                          className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/70 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirm((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-neutral-200 transition-colors cursor-pointer"
                          aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                        >
                          {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-neutral-400 cursor-pointer pt-1 select-none">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={acceptedTerms}
                        onClick={() => setAcceptedTerms((v) => !v)}
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                          acceptedTerms
                            ? 'bg-violet-600 border-violet-500 text-white'
                            : 'bg-neutral-950 border-neutral-700 hover:border-neutral-500'
                        }`}
                      >
                        {acceptedTerms && <Check className="w-3 h-3" />}
                      </button>
                      <span className="leading-relaxed">
                        I agree to the{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenLegal('terms');
                          }}
                          className="text-violet-400 hover:text-violet-300 underline cursor-pointer"
                        >
                          Terms of Service
                        </button>{' '}
                        and{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenLegal('privacy');
                          }}
                          className="text-violet-400 hover:text-violet-300 underline cursor-pointer"
                        >
                          Privacy Policy
                        </button>
                        .
                      </span>
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 active:scale-[0.99] text-sm font-semibold text-white transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {mode === 'signup'
                      ? 'Create Free Account'
                      : mode === 'login'
                        ? 'Sign In'
                        : 'Send Reset Link'}
                  </span>
                </button>
              </form>

              {mode !== 'forgot' && (
                <>
                  <div className="relative flex items-center gap-3 text-[11px] text-neutral-500">
                    <div className="flex-1 h-px bg-neutral-800/80" />
                    <span>or continue with</span>
                    <div className="flex-1 h-px bg-neutral-800/80" />
                  </div>

                  <button
                    type="button"
                    onClick={onGoogleSignIn}
                    disabled={isSubmitting}
                    className="w-full py-2.5 px-4 rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:opacity-60 border border-neutral-800 hover:border-neutral-700 text-sm font-medium text-neutral-100 transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                  >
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
                    <span>Continue with Google</span>
                  </button>
                </>
              )}

              {mode === 'forgot' && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs text-neutral-400 hover:text-neutral-200 transition-colors cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
