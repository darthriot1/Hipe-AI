import React, { useState, useEffect, useCallback } from 'react';
import {
  User as UserIcon,
  Shield,
  Mail,
  KeyRound,
  Trash2,
  LogOut,
  Check,
  Loader2,
  AlertCircle,
  Brain,
  ArrowLeft,
  BarChart3,
  RefreshCw,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  updatePassword,
  updateProfile,
  deleteUser,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase.ts';
import {
  AccountProfile,
  DailyUsageSnapshot,
  EmailPreferences,
  PlanLimits,
  UserPreferences,
} from '../types.ts';
import { authFetch } from '../utils/authFetch.ts';
import { evaluatePasswordStrength } from './AuthPage.tsx';
import { deleteAllUserData, updateAccountDetails } from '../services/memoryService.ts';

interface AccountSettingsViewProps {
  user: FirebaseUser;
  accountProfile: AccountProfile | null;
  preferences: UserPreferences;
  memoryCount: number;
  sessionCount: number;
  onAccountUpdated: (patch: { fullName?: string; displayName?: string; emailPreferences?: EmailPreferences }) => void;
  onOpenMemories: () => void;
  onOpenLegal: (doc: 'terms' | 'privacy') => void;
  onSignOut: () => Promise<void>;
  onAccountDeleted: () => void;
  onBackToChat: () => void;
}

function mapFirebaseAuthError(err: any, fallback: string): string {
  const code = String(err?.code || '');
  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
    return 'Current password is incorrect.';
  }
  if (code === 'auth/weak-password') {
    return 'New password is too weak. Use at least 8 characters with mixed case, numbers, and symbols.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'For your security, please re-enter your password or sign in again before making this change.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Verification popup was closed before completing.';
  }
  return err?.message || fallback;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  user,
  accountProfile,
  preferences,
  memoryCount,
  sessionCount,
  onAccountUpdated,
  onOpenMemories,
  onOpenLegal,
  onSignOut,
  onAccountDeleted,
  onBackToChat,
}) => {
  const isPasswordUser = user.providerData.some((p) => p.providerId === 'password');
  const isGoogleUser = user.providerData.some((p) => p.providerId === 'google.com');

  const [fullName, setFullName] = useState(accountProfile?.fullName || user.displayName || '');
  const [displayName, setDisplayName] = useState(preferences.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [emailPrefs, setEmailPrefs] = useState<EmailPreferences>(
    accountProfile?.emailPreferences || {
      productUpdates: true,
      tipsAndGuides: true,
      securityAlerts: true,
    }
  );
  const [savingEmailPrefs, setSavingEmailPrefs] = useState(false);
  const [emailPrefsSaved, setEmailPrefsSaved] = useState(false);

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(user.emailVerified);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [dailyUsage, setDailyUsage] = useState<DailyUsageSnapshot | null>(null);
  const [planLimits, setPlanLimits] = useState<PlanLimits | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(true);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setFullName(accountProfile?.fullName || user.displayName || '');
    setDisplayName(preferences.displayName || '');
  }, [accountProfile?.fullName, user.displayName, preferences.displayName]);

  useEffect(() => {
    if (accountProfile?.emailPreferences) {
      setEmailPrefs(accountProfile.emailPreferences);
    }
  }, [accountProfile?.emailPreferences]);

  useEffect(() => {
    setIsEmailVerified(user.emailVerified);
  }, [user.emailVerified]);

  const fetchAccountUsage = useCallback(async () => {
    setLoadingUsage(true);
    try {
      const res = await authFetch('/api/account/me');
      if (res.ok) {
        const data = await res.json();
        setDailyUsage(data.dailyUsage || null);
        setPlanLimits(data.limits || null);
      }
    } catch {
      // leave defaults silently
    } finally {
      setLoadingUsage(false);
    }
  }, []);

  useEffect(() => {
    fetchAccountUsage();
  }, [fetchAccountUsage]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    const cleanFull = fullName.trim().slice(0, 120);
    const cleanDisplay = displayName.trim().slice(0, 100) || cleanFull.split(/\s+/)[0] || '';
    if (cleanFull.length < 2) {
      setProfileMessage({ type: 'err', text: 'Full name must be at least 2 characters.' });
      return;
    }

    setSavingProfile(true);
    try {
      await updateProfile(user, { displayName: cleanFull });
      await updateAccountDetails(user.uid, {
        fullName: cleanFull,
        displayName: cleanDisplay,
        email: user.email || '',
      });
      onAccountUpdated({ fullName: cleanFull, displayName: cleanDisplay });
      setProfileMessage({ type: 'ok', text: 'Profile updated.' });
    } catch (err: any) {
      setProfileMessage({ type: 'err', text: err?.message || 'Could not save profile changes.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleResendVerification = async () => {
    setVerifyBusy(true);
    setVerifyMessage(null);
    try {
      await sendEmailVerification(user);
      setVerifyMessage('Verification email sent. Check your inbox and spam folder.');
    } catch (err: any) {
      setVerifyMessage(mapFirebaseAuthError(err, 'Could not send verification email right now.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    setVerifyBusy(true);
    setVerifyMessage(null);
    try {
      await user.reload();
      await user.getIdToken(true);
      setIsEmailVerified(Boolean(auth.currentUser?.emailVerified));
      setVerifyMessage(
        auth.currentUser?.emailVerified
          ? 'Email verified successfully.'
          : 'Email is not verified yet. Open the link in your inbox, then refresh again.'
      );
    } catch (err: any) {
      setVerifyMessage(err?.message || 'Could not refresh verification status.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);

    if (!user.email) {
      setPasswordMessage({ type: 'err', text: 'No email address is linked to this account.' });
      return;
    }
    if (!currentPassword) {
      setPasswordMessage({ type: 'err', text: 'Enter your current password to continue.' });
      return;
    }
    const strength = evaluatePasswordStrength(newPassword);
    if (!strength.meetsMinimum) {
      setPasswordMessage({
        type: 'err',
        text: 'New password must be at least 8 characters with uppercase, lowercase, a number, and a symbol.',
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordMessage({ type: 'err', text: 'New passwords do not match.' });
      return;
    }

    setSavingPassword(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordMessage({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err: any) {
      setPasswordMessage({ type: 'err', text: mapFirebaseAuthError(err, 'Could not change password.') });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleEmailPref = async (key: keyof EmailPreferences) => {
    const next: EmailPreferences = { ...emailPrefs, [key]: !emailPrefs[key] };
    setEmailPrefs(next);
    setSavingEmailPrefs(true);
    setEmailPrefsSaved(false);
    try {
      await updateAccountDetails(user.uid, { emailPreferences: next });
      onAccountUpdated({ emailPreferences: next });
      setEmailPrefsSaved(true);
      setTimeout(() => setEmailPrefsSaved(false), 2000);
    } catch {
      setEmailPrefs(emailPrefs);
    } finally {
      setSavingEmailPrefs(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleteError(null);
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE in the box to confirm permanent account removal.');
      return;
    }

    setDeleting(true);
    try {
      // Re-authenticate before permanent deletion
      if (isPasswordUser && user.email) {
        if (!deletePassword) {
          setDeleteError('Please enter your current password to verify your identity.');
          setDeleting(false);
          return;
        }
        const credential = EmailAuthProvider.credential(user.email, deletePassword);
        await reauthenticateWithCredential(user, credential);
      } else if (isGoogleUser) {
        try {
          await reauthenticateWithPopup(user, googleProvider);
        } catch (err: any) {
          if (err?.code === 'auth/popup-closed-by-user') {
            setDeleteError('Google confirmation was cancelled. Your account was not deleted.');
            setDeleting(false);
            return;
          }
          throw err;
        }
      }

      // 1. Notify backend to clear in-memory usage state while token is still valid
      await authFetch('/api/account/deleted', { method: 'POST' }).catch(() => {});

      // 2. Delete all Firestore data (messages -> sessions -> memories -> profile doc)
      await deleteAllUserData(user.uid);

      // 3. Delete Firebase Authentication account
      await deleteUser(user);

      onAccountDeleted();
    } catch (err: any) {
      setDeleteError(mapFirebaseAuthError(err, 'Could not delete account. Please try again.'));
    } finally {
      setDeleting(false);
    }
  };

  const msgLimit = planLimits?.dailyMessages ?? 100;
  const tokLimit = planLimits?.dailyTokens ?? 200_000;
  const msgUsed = dailyUsage?.messages ?? 0;
  const tokUsed = dailyUsage?.tokens ?? 0;
  const msgPct = Math.min(100, Math.round((msgUsed / msgLimit) * 100));
  const tokPct = Math.min(100, Math.round((tokUsed / tokLimit) * 100));

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-neutral-100">
            Account Settings
          </h1>
          <p className="text-sm text-neutral-400">
            Manage your personal profile, security, email preferences, and workspace data.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToChat}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-200 transition-colors self-start whitespace-nowrap cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Chat</span>
        </button>
      </div>

      {/* Top Row: Account Overview & Usage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 p-5 rounded-2xl bg-[#0c0c12] border border-neutral-800/90 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0 overflow-hidden">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={fullName || 'Account avatar'}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <UserIcon className="w-5 h-5 text-violet-400" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-neutral-100 truncate">
                  {fullName || user.displayName || 'Hipe Member'}
                </div>
                <div className="text-xs text-neutral-400 truncate">{user.email}</div>
              </div>
            </div>
            <span className="text-xs font-medium text-violet-300 whitespace-nowrap shrink-0">
              {accountProfile?.plan === 'premium' ? 'Premium Plan' : 'Free Plan'}
            </span>
          </div>

          <div className="pt-3 border-t border-neutral-800/70 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-neutral-500">Account ID</div>
              <div className="font-mono text-neutral-300 truncate mt-0.5" title={user.uid}>
                {user.uid}
              </div>
            </div>
            <div>
              <div className="text-neutral-500">Sign-in Method</div>
              <div className="text-neutral-300 mt-0.5">
                {isGoogleUser && isPasswordUser
                  ? 'Google & Email'
                  : isGoogleUser
                    ? 'Google'
                    : 'Email & Password'}
              </div>
            </div>
            <div>
              <div className="text-neutral-500">Email Verification</div>
              <div className={`mt-0.5 font-medium ${isEmailVerified ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isEmailVerified ? 'Verified' : 'Pending verification'}
              </div>
            </div>
            <div>
              <div className="text-neutral-500">Workspace Records</div>
              <div className="text-neutral-300 font-mono tabular-nums mt-0.5">
                {sessionCount} chats · {memoryCount} memories
              </div>
            </div>
          </div>

          {!isEmailVerified && (
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-800/50 space-y-2.5 text-xs">
              <p className="text-amber-200 leading-relaxed">
                Verify your email address to strengthen account recovery and security.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={verifyBusy}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium transition-colors cursor-pointer"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  onClick={handleRefreshVerification}
                  disabled={verifyBusy}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-200 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${verifyBusy ? 'animate-spin' : ''}`} />
                  <span>I’ve Verified</span>
                </button>
              </div>
              {verifyMessage && <p className="text-amber-100/90">{verifyMessage}</p>}
            </div>
          )}
        </section>

        {/* Plan & Usage Overview (Subscription-Ready, No Paid Billing Active) */}
        <section className="lg:col-span-6 p-5 rounded-2xl bg-[#0c0c12] border border-neutral-800/90 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-neutral-100 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-400" />
              <span>Plan & Daily Usage</span>
            </h2>
            <span className="text-xs text-neutral-500">Billing not active</span>
          </div>

          {loadingUsage ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Loading usage...</span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-300">Messages today</span>
                  <span className="font-mono text-neutral-400 tabular-nums">
                    {msgUsed} / {msgLimit}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-neutral-900 overflow-hidden">
                  <div
                    className="h-full bg-violet-500 rounded-full transition-all"
                    style={{ width: `${msgPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-300">Tokens today</span>
                  <span className="font-mono text-neutral-400 tabular-nums">
                    {tokUsed.toLocaleString()} / {tokLimit.toLocaleString()}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-neutral-900 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 rounded-full transition-all"
                    style={{ width: `${tokPct}%` }}
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-neutral-800/70 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
                <span className="font-mono tabular-nums">
                  Lifetime: {(accountProfile?.usage.totalMessages ?? 0).toLocaleString()} msgs ·{' '}
                  {(accountProfile?.usage.totalTokens ?? 0).toLocaleString()} tokens
                </span>
                <button
                  type="button"
                  onClick={onOpenMemories}
                  className="inline-flex items-center gap-1.5 text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
                >
                  <Brain className="w-3.5 h-3.5" />
                  <span>Manage Memories</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Middle Row: Edit Profile & Security */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleSaveProfile}
          className="p-5 rounded-2xl bg-[#0c0c12] border border-neutral-800/90 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
            <UserIcon className="w-4 h-4 text-violet-400" />
            <h2>Edit Profile</h2>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="acct-fullname" className="block text-xs font-medium text-neutral-300">
              Full name
            </label>
            <input
              id="acct-fullname"
              type="text"
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 focus:outline-none focus:border-violet-500/60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="acct-displayname" className="block text-xs font-medium text-neutral-300">
              What Hipe should call you
            </label>
            <input
              id="acct-displayname"
              type="text"
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 focus:outline-none focus:border-violet-500/60"
            />
          </div>

          {profileMessage && (
            <div
              className={`text-xs flex items-center gap-1.5 ${
                profileMessage.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {profileMessage.type === 'ok' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" />
              )}
              <span>{profileMessage.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save Profile</span>
          </button>
        </form>

        {/* Change Password */}
        <section className="p-5 rounded-2xl bg-[#0c0c12] border border-neutral-800/90 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
              <KeyRound className="w-4 h-4 text-blue-400" />
              <h2>Change Password</h2>
            </div>
            {isPasswordUser && (
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="text-xs text-neutral-400 hover:text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPasswords ? 'Hide' : 'Show'}</span>
              </button>
            )}
          </div>

          {!isPasswordUser ? (
            <div className="p-4 rounded-xl bg-neutral-950/70 border border-neutral-800/80 text-xs text-neutral-400 leading-relaxed">
              You signed in with Google. Password management is handled directly through your Google account security settings.
            </div>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-3">
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/60"
              />
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="New strong password (8+ chars, upper/lower/num/symbol)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/60"
              />
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Confirm new password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/60"
              />

              {passwordMessage && (
                <div
                  className={`text-xs flex items-center gap-1.5 ${
                    passwordMessage.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {passwordMessage.type === 'ok' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{passwordMessage.text}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 border border-neutral-700 text-xs font-semibold text-neutral-100 transition-colors cursor-pointer"
              >
                {savingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Update Password</span>
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Email Preferences */}
      <section className="p-5 rounded-2xl bg-[#0c0c12] border border-neutral-800/90 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
            <Mail className="w-4 h-4 text-violet-400" />
            <h2>Email Preferences</h2>
          </div>
          {emailPrefsSaved && (
            <span className="text-xs text-emerald-400 inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> Saved
            </span>
          )}
        </div>

        <div className="divide-y divide-neutral-800/70">
          {(
            [
              {
                key: 'productUpdates' as const,
                title: 'Product updates',
                desc: 'Occasional announcements about new Hipe features and improvements.',
              },
              {
                key: 'tipsAndGuides' as const,
                title: 'Tips and workflows',
                desc: 'Practical guides on Memory Vault, Vibe Modes, and voice workflows.',
              },
              {
                key: 'securityAlerts' as const,
                title: 'Security notices',
                desc: 'Important notifications about account sign-ins and security changes.',
              },
            ]
          ).map((item) => {
            const enabled = emailPrefs[item.key];
            return (
              <div key={item.key} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-neutral-100">{item.title}</div>
                  <div className="text-xs text-neutral-400">{item.desc}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={savingEmailPrefs}
                  onClick={() => handleToggleEmailPref(item.key)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                    enabled ? 'bg-violet-600' : 'bg-neutral-800'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Session & Account Deletion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pb-8">
        <section className="p-5 rounded-2xl bg-[#0c0c12] border border-neutral-800/90 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-neutral-100 flex items-center gap-2">
              <Shield className="w-4 h-4 text-neutral-400" />
              <span>Session & Legal</span>
            </h2>
            <p className="text-xs text-neutral-400">
              Sign out cleanly on this device to clear your active session cache.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-xs font-semibold text-neutral-100 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <div className="flex items-center gap-4 text-xs text-neutral-500">
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:text-neutral-200 transition-colors cursor-pointer"
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="hover:text-neutral-200 transition-colors cursor-pointer"
              >
                Privacy
              </button>
            </div>
          </div>
        </section>

        <section className="p-5 rounded-2xl bg-rose-950/15 border border-rose-900/50 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-rose-200 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>Delete Account</span>
            </h2>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Permanently deletes your profile, all conversations, and every entry in your Memory Vault. This cannot be undone.
            </p>
          </div>

          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="px-4 py-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/70 text-xs font-semibold text-rose-200 transition-colors cursor-pointer"
            >
              Delete My Account
            </button>
          ) : (
            <div className="space-y-3 pt-2 border-t border-rose-900/40">
              {isPasswordUser && (
                <input
                  type="password"
                  placeholder="Enter your current password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-rose-500/70"
                />
              )}
              <input
                type="text"
                placeholder="Type DELETE to confirm"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-rose-500/70"
              />
              {deleteError && <p className="text-xs text-rose-300">{deleteError}</p>}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteAccount}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Permanent Delete</span>
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeleteConfirmText('');
                    setDeletePassword('');
                    setDeleteError(null);
                  }}
                  className="px-3 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-xs font-medium text-neutral-300 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
