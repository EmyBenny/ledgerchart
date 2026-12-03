import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store as StoreIcon,
  UserCheck,
} from 'lucide-react';
import { auth, db, googleProvider } from '../lib/firebase';
import {
  deriveStaffCredential,
  hashStaffEmail,
  hashStaffNameAnswer,
  normalizeStaffEmail,
} from '../lib/staffAuth';
import { verifyTotpCode } from '../lib/totp';
import {
  acceptStaffInvite,
  createStoreWorkspace,
  updateUserSecuritySettings,
} from '../lib/storeOperations';
import type { StaffDirectoryEntry, StaffInvite, UserPrivateSecurity } from '../types';

interface AuthScreenProps {
  portalTarget?: 'ledgercart' | 'admin';
  onBackToStore?: () => void;
  onSwitchTargetPortal?: (next: 'ledgercart' | 'admin') => void;
  onSignInError?: (msg: string) => void;
}

function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email & password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export const AuthSignInScreen: React.FC<AuthScreenProps> = ({
  portalTarget = 'ledgercart',
  onBackToStore,
  onSwitchTargetPortal,
}) => {
  const [portal, setPortal] = useState<'owner' | 'staff'>('owner');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Staff Login (Email + Security Question of Full Name)
  const [staffStep, setStaffStep] = useState<'email' | 'question'>('email');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffEntry, setStaffEntry] = useState<StaffDirectoryEntry | null>(null);
  const [securityNameAnswer, setSecurityNameAnswer] = useState('');
  const [needsExistingAccountAuth, setNeedsExistingAccountAuth] = useState(false);
  const [existingStaffPassword, setExistingStaffPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const switchPortal = (next: 'owner' | 'staff') => {
    setPortal(next);
    setError(null);
    setNotice(null);
    setNeedsExistingAccountAuth(false);
    setExistingStaffPassword('');
  };

  const resetStaffLookup = () => {
    setStaffStep('email');
    setStaffEntry(null);
    setSecurityNameAnswer('');
    setNeedsExistingAccountAuth(false);
    setExistingStaffPassword('');
    setError(null);
    setNotice(null);
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    try {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const trimmedName = fullName.trim();
        if (trimmedName) {
          await updateProfile(cred.user, { displayName: trimmedName });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Verification screen offers manual resend if initial send throttles
        }
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleStaffEmailLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const normalized = normalizeStaffEmail(staffEmail);
    try {
      const emailHash = await hashStaffEmail(normalized);
      const snap = await getDoc(doc(db, 'staffDirectory', emailHash));
      if (!snap.exists()) {
        setError('No cashier or manager account found for this email. Only a store owner can appoint staff.');
        return;
      }
      const entry = snap.data() as StaffDirectoryEntry;
      if (entry.status === 'revoked') {
        setError('Your staff access has been revoked by the store owner.');
        return;
      }
      setStaffEntry(entry);
      setStaffStep('question');
      setSecurityNameAnswer('');
      setNeedsExistingAccountAuth(false);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleStaffSecurityVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffEntry) return;
    setLoading(true);
    setError(null);
    setNotice(null);

    const normalized = normalizeStaffEmail(staffEmail);
    try {
      const answerHash = await hashStaffNameAnswer(normalized, securityNameAnswer);
      if (answerHash !== staffEntry.nameHash) {
        setError('Incorrect name. Enter the exact full name appointed by your store owner.');
        return;
      }

      if (needsExistingAccountAuth) {
        if (!existingStaffPassword) {
          setError('Enter the password for your existing account or continue with Google.');
          return;
        }
        await signInWithEmailAndPassword(auth, normalized, existingStaffPassword);
        return;
      }

      const derivedCred = await deriveStaffCredential(
        normalized,
        securityNameAnswer,
        staffEntry.inviteId
      );
      try {
        await signInWithEmailAndPassword(auth, normalized, derivedCred);
      } catch (signInErr) {
        const code = (signInErr as { code?: string })?.code || '';
        if (
          staffEntry.status === 'pending' &&
          (code === 'auth/invalid-credential' || code === 'auth/wrong-password')
        ) {
          setNeedsExistingAccountAuth(true);
          setNotice(
            'Security answer verified. Because this email already has an existing account, sign in with that account password or Google below to link your role.'
          );
          return;
        }
        throw signInErr;
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address first so we can send a password reset link.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setNotice(`Password reset link sent to ${trimmedEmail}.`);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    setError(null);
    setNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const busy = loading || googleLoading;

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-slate-950">
      {/* Left: Editorial Retail Showcase */}
      <div className="relative lg:col-span-7 min-h-[260px] lg:min-h-screen overflow-hidden bg-slate-900">
        {!imgFailed ? (
          <img
            src="/src/assets/images/login_store_showcase_1796202223940.jpg"
            alt="Modern supermarket checkout counter and stocked oak shelves"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-teal-900 via-slate-900 to-slate-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/20" />

        <div className="relative z-10 flex h-full flex-col justify-between p-8 lg:p-14 text-white">
          <div>
            <span className="text-xl font-bold tracking-tight">LedgerCart</span>
          </div>

          <div className="max-w-xl space-y-4">
            <h1 className="text-3xl lg:text-4xl font-bold tracking-tight leading-tight text-balance">
              Smart supermarket billing, multi-branch stock control, and accounting in one workspace.
            </h1>
            <p className="text-sm lg:text-base text-slate-200 leading-relaxed max-w-lg">
              Deduct stock automatically at checkout, issue digital receipts, monitor goods in and goods out across every store location, and stay operational offline.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300">
              <span>Real-time stock sync</span>
              <span aria-hidden="true">·</span>
              <span>Offline POS queue</span>
              <span aria-hidden="true">·</span>
              <span>Owner-appointed staff access</span>
              <span aria-hidden="true">·</span>
              <span>PDF &amp; CSV accounting</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Sign In & Registration Panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white dark:bg-slate-950">
        <div className="w-full max-w-md space-y-6">
          {(onBackToStore || onSwitchTargetPortal) && (
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              {onBackToStore ? (
                <button
                  type="button"
                  onClick={onBackToStore}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Online Store
                </button>
              ) : (
                <span />
              )}
              {onSwitchTargetPortal && (
                <button
                  type="button"
                  onClick={() =>
                    onSwitchTargetPortal(portalTarget === 'admin' ? 'ledgercart' : 'admin')
                  }
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {portalTarget === 'admin' ? 'Switch to LedgerCart Portal' : 'Switch to Admin Portal'}
                </button>
              )}
            </div>
          )}

          {/* Top-level Portal Selector: Owner vs Appointed Staff */}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => switchPortal('owner')}
              className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                portal === 'owner'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Owner Sign In
            </button>
            <button
              type="button"
              onClick={() => switchPortal('staff')}
              className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                portal === 'staff'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Staff Login
            </button>
          </div>

          {portal === 'owner' ? (
            <>
              <div className="space-y-1.5">
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {mode === 'signin'
                    ? portalTarget === 'admin'
                      ? 'Sign in to Admin Portal'
                      : 'Sign in to LedgerCart Portal'
                    : 'Create an owner account'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {mode === 'signin'
                    ? 'Store owners sign in here. Cashiers & Managers use the Staff Login tab.'
                    : 'Register as a store owner with your email and password or Google.'}
                </p>
              </div>

              {/* Owner Sign-In / Sign-Up Sub-Toggle */}
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Create owner account
                </button>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {/* Owner Email & Password Form */}
              <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-4">
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Owner Full Name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Alex Morgan"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@supermarket.com"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePasswordReset()}
                        className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-3.5 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loading
                    ? mode === 'signin'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'signin'
                      ? 'Sign in with Email'
                      : 'Create Owner Account'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 shrink-0 text-xs text-slate-400 dark:text-slate-500">or</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="w-full inline-flex items-center justify-center gap-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                {googleLoading ? 'Connecting to Google...' : 'Continue with Google'}
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-teal-700 dark:text-teal-400">
                  <UserCheck className="w-5 h-5" />
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                    Cashier &amp; Manager Login
                  </h2>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {staffStep === 'email'
                    ? 'Enter your appointed staff email. Only the store owner can create cashier and manager accounts.'
                    : 'Answer the security question using the exact full name appointed by your store owner.'}
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {staffStep === 'email' ? (
                <form onSubmit={(e) => void handleStaffEmailLookup(e)} className="space-y-4">
                  <div>
                    <label
                      htmlFor="staff-login-email"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Appointed Staff Email
                    </label>
                    <input
                      id="staff-login-email"
                      type="email"
                      required
                      autoFocus
                      autoComplete="email"
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      placeholder="cashier@supermarket.com"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loading ? 'Checking staff record...' : 'Continue'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleStaffSecurityVerify(e)} className="space-y-4">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {normalizeStaffEmail(staffEmail)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Appointed Role:{' '}
                        <span className="capitalize font-semibold text-teal-700 dark:text-teal-400">
                          {staffEntry?.role}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={resetStaffLookup}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Change email
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="staff-security-name"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Security Question: What is your full name as appointed by the store owner?
                    </label>
                    <input
                      id="staff-security-name"
                      type="text"
                      required
                      autoFocus
                      autoComplete="name"
                      value={securityNameAnswer}
                      onChange={(e) => setSecurityNameAnswer(e.target.value)}
                      placeholder="Enter your exact full name"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  {needsExistingAccountAuth && (
                    <div>
                      <label
                        htmlFor="staff-existing-password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Existing Account Password
                      </label>
                      <input
                        id="staff-existing-password"
                        type="password"
                        value={existingStaffPassword}
                        onChange={(e) => setExistingStaffPassword(e.target.value)}
                        placeholder="Enter password for your existing account"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loading ? 'Verifying & Signing In...' : 'Verify & Sign In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  {needsExistingAccountAuth && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGoogleLogin()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      {googleLoading ? 'Connecting to Google...' : 'Continue with Google to link role'}
                    </button>
                  )}
                </form>
              )}
            </>
          )}

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
              <span>
                {portal === 'owner'
                  ? 'Owners manage all stores, staff appointments, and TOTP MFA. Appointed Cashiers and Managers sign in under Staff Login.'
                  : 'Cashiers can sell and issue receipts. Managers oversee store operations without Team & MFA or account creation access.'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface EmailVerificationProps {
  user: User;
  onVerified: () => void;
}

export const EmailVerificationScreen: React.FC<EmailVerificationProps> = ({
  user,
  onVerified,
}) => {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCheckVerification = async () => {
    setChecking(true);
    setError(null);
    setMessage(null);
    try {
      await user.reload();
      await user.getIdToken(true);
      if (auth.currentUser?.emailVerified) {
        onVerified();
      } else {
        setError('Your email is not verified yet. Open the verification link in your inbox, then click Continue.');
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    setMessage(null);
    try {
      await sendEmailVerification(user);
      setMessage(`Verification email sent to ${user.email}. Check your inbox and spam folder.`);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700/10 text-teal-700 dark:text-teal-400">
            <MailCheck className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Verify your email address
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            We sent a verification link to{' '}
            <span className="font-medium text-slate-900 dark:text-slate-200">{user.email}</span>.
            Confirm your email to protect store access and staff invitations.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckVerification()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking status...' : "I've verified my email — Continue"}
          </button>

          <button
            type="button"
            disabled={resending}
            onClick={() => void handleResend()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {resending ? 'Sending...' : 'Resend verification email'}
          </button>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
};

interface MfaChallengeProps {
  user: User;
  security: UserPrivateSecurity;
  onVerified: () => void;
}

export const MfaChallengeScreen: React.FC<MfaChallengeProps> = ({
  user,
  security,
  onVerified,
}) => {
  const [code, setCode] = useState('');
  const [useBackup, setUseBackup] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setChecking(true);
    try {
      if (useBackup) {
        const normalized = code.trim().toUpperCase();
        const idx = security.backupCodes.indexOf(normalized);
        if (idx === -1) {
          setError('Invalid or already used backup recovery code.');
          return;
        }
        const remaining = security.backupCodes.filter((_, i) => i !== idx);
        await updateUserSecuritySettings(user.uid, { backupCodes: remaining });
        onVerified();
      } else {
        const valid = await verifyTotpCode(security.totpSecret, code);
        if (!valid) {
          setError('Incorrect 6-digit authenticator code. Check your device clock and try again.');
          return;
        }
        onVerified();
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700/10 text-teal-700 dark:text-teal-400">
            <KeyRound className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Two-Factor Verification
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Signed in as <span className="font-medium text-slate-900 dark:text-slate-200">{user.email}</span>. Enter your {useBackup ? 'single-use backup code' : '6-digit authenticator code'} to unlock the POS workspace.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {useBackup ? 'Backup Recovery Code' : '6-Digit Authenticator Code'}
            </label>
            <input
              type="text"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={useBackup ? 'ABCD-EFGH' : '000000'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={checking}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {checking ? 'Verifying...' : 'Verify & Unlock'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => {
              setUseBackup(!useBackup);
              setCode('');
              setError(null);
            }}
            className="text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer"
          >
            {useBackup ? 'Use authenticator app instead' : 'Use a backup recovery code'}
          </button>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
};

interface OnboardingProps {
  user: User;
  pendingInvites: StaffInvite[];
  onWorkspaceReady: (storeId: string, branchId: string) => void;
}

export const WorkspaceOnboardingScreen: React.FC<OnboardingProps> = ({
  user,
  pendingInvites,
  onWorkspaceReady,
}) => {
  const [storeName, setStoreName] = useState('FreshMart Supermarket');
  const [branchName, setBranchName] = useState('Main Flagship Store');
  const [branchCode, setBranchCode] = useState('HQ-01');
  const [branchAddress, setBranchAddress] = useState('');
  const [currency, setCurrency] = useState('$');
  const [taxRate, setTaxRate] = useState('7.5');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await createStoreWorkspace(user, {
        storeName,
        branchName,
        branchCode,
        branchAddress,
        currency,
        taxRate: parseFloat(taxRate) || 0,
      });
      onWorkspaceReady(res.storeId, res.branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (invite: StaffInvite) => {
    setSubmitting(true);
    setError(null);
    try {
      await acceptStaffInvite(user, invite);
      onWorkspaceReady(invite.storeId, invite.assignedBranchId === 'all' ? '' : invite.assignedBranchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Set up your retail workspace
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Signed in as {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {pendingInvites.length > 0 && (
          <div className="rounded-xl border border-teal-600/30 bg-teal-50/70 dark:bg-teal-950/20 p-6 space-y-4">
            <div className="flex items-center gap-2 text-teal-800 dark:text-teal-300">
              <CheckCircle2 className="w-5 h-5" />
              <h2 className="text-base font-semibold">Pending Team Invitations</h2>
            </div>
            <div className="space-y-3">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Store ID: <span className="font-mono">{inv.storeId}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Role: <span className="capitalize font-medium">{inv.role}</span> · Scope: {inv.assignedBranchId === 'all' ? 'All Branches' : inv.assignedBranchId}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleAcceptInvite(inv)}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    Join Store Team
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6"
        >
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-teal-700/10 text-teal-700 dark:text-teal-400 flex items-center justify-center">
              <StoreIcon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Create a new Supermarket or Shop
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                You can add unlimited additional shop branches anytime after setup.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Business / Supermarket Name
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                First Branch Name
              </label>
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Branch Code
              </label>
              <input
                type="text"
                required
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Branch Address
              </label>
              <input
                type="text"
                value={branchAddress}
                onChange={(e) => setBranchAddress(e.target.value)}
                placeholder="100 Commerce Avenue, Downtown"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Currency Symbol
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              >
                <option value="$">USD ($)</option>
                <option value="£">GBP (£)</option>
                <option value="€">EUR (€)</option>
                <option value="₦">NGN (₦)</option>
                <option value="KES ">KES (KES)</option>
                <option value="₵">GHS (₵)</option>
                <option value="₹">INR (₹)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Default Sales Tax / VAT (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="50"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Building2 className="w-4 h-4" />
            {submitting ? 'Creating Store Workspace...' : 'Launch Store Workspace'}
          </button>
        </form>
      </div>
    </div>
  );
};

export const StaffRevokedScreen: React.FC<{ email?: string | null; status?: string }> = ({
  email,
  status,
}) => {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-5">
        <div className="space-y-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-red-600/10 text-red-600 dark:text-red-400">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {status === 'revoked' ? 'Staff Access Revoked' : 'Awaiting Store Owner Approval'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {email ? (
              <>
                Signed in as <span className="font-medium text-slate-900 dark:text-slate-200">{email}</span>.{' '}
              </>
            ) : null}
            {status === 'revoked'
              ? 'Your cashier or manager access has been revoked. Contact your store owner to restore access.'
              : 'Your staff account is not currently active on a store. Contact your store owner to activate or restore your appointment.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void signOut(auth)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );
};
