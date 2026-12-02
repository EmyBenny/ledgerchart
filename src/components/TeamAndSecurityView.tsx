import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Copy,
  KeyRound,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { getPushPermission, requestPushPermission } from '../lib/notifications';
import {
  appointStaffMember,
  updateStaffMemberRole,
  updateStoreSettings,
  updateUserSecuritySettings,
} from '../lib/storeOperations';
import {
  buildOtpAuthUri,
  generateBackupCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../lib/totp';
import type {
  Branch,
  StaffInvite,
  StaffMember,
  Store,
  UserPrivateSecurity,
  UserRole,
} from '../types';

interface TeamAndSecurityViewProps {
  store: Store;
  branches: Branch[];
  staff: StaffMember[];
  invites: StaffInvite[];
  user: User;
  role: UserRole;
  security: UserPrivateSecurity | null;
}

export const TeamAndSecurityView: React.FC<TeamAndSecurityViewProps> = ({
  store,
  branches,
  staff,
  invites,
  user,
  role,
  security,
}) => {
  const isOwner = role === 'owner';

  // Store Settings State
  const [storeName, setStoreName] = useState(store.name);
  const [currency, setCurrency] = useState(store.currency);
  const [taxRate, setTaxRate] = useState(String(store.taxRate));
  const [receiptFooter, setReceiptFooter] = useState(store.receiptFooter);
  const [savingStore, setSavingStore] = useState(false);
  const [storeSaved, setStoreSaved] = useState(false);

  // Appoint Cashier / Manager State
  const [staffName, setStaffName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'manager' | 'cashier'>('cashier');
  const [inviteBranch, setInviteBranch] = useState('all');
  const [inviting, setInviting] = useState(false);
  const [appointError, setAppointError] = useState<string | null>(null);
  const [appointNotice, setAppointNotice] = useState<string | null>(null);

  // TOTP MFA Enrollment State
  const [enrollingMfa, setEnrollingMfa] = useState(false);
  const [pendingSecret, setPendingSecret] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [freshBackupCodes, setFreshBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Push Notification State
  const [pushPerm, setPushPerm] = useState(getPushPermission());

  const inviteById = useMemo(() => new Map(invites.map((i) => [i.id, i])), [invites]);

  useEffect(() => {
    setStoreName(store.name);
    setCurrency(store.currency);
    setTaxRate(String(store.taxRate));
    setReceiptFooter(store.receiptFooter);
  }, [store]);

  if (!isOwner) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Only the Store Owner can access Team &amp; MFA settings.
        </p>
      </div>
    );
  }

  const startMfaEnrollment = async () => {
    const secret = generateTotpSecret();
    const uri = buildOtpAuthUri(user.email || user.uid, 'LedgerCart', secret);
    const dataUrl = await QRCode.toDataURL(uri, { width: 180, margin: 1 });
    setPendingSecret(secret);
    setQrUrl(dataUrl);
    setVerifyCode('');
    setMfaError(null);
    setEnrollingMfa(true);
  };

  const confirmMfaEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    const ok = await verifyTotpCode(pendingSecret, verifyCode);
    if (!ok) {
      setMfaError('Code did not match. Scan the QR code in Google Authenticator/Authy and enter the 6-digit code.');
      return;
    }
    const codes = generateBackupCodes(8);
    await updateUserSecuritySettings(user.uid, {
      mfaEnabled: true,
      totpSecret: pendingSecret,
      backupCodes: codes,
    });
    setFreshBackupCodes(codes);
    setEnrollingMfa(false);
  };

  const disableMfa = async () => {
    await updateUserSecuritySettings(user.uid, {
      mfaEnabled: false,
      totpSecret: '',
      backupCodes: [],
    });
    setFreshBackupCodes([]);
  };

  const handleSaveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStore(true);
    setStoreSaved(false);
    try {
      await updateStoreSettings(store.id, {
        name: storeName,
        currency,
        taxRate: parseFloat(taxRate) || 0,
        receiptFooter,
      });
      setStoreSaved(true);
    } finally {
      setSavingStore(false);
    }
  };

  const handleAppointStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = staffName.trim();
    const trimmedEmail = inviteEmail.trim().toLowerCase();
    if (!trimmedName || !trimmedEmail) return;

    setInviting(true);
    setAppointError(null);
    setAppointNotice(null);
    try {
      const res = await appointStaffMember(store, {
        staffName: trimmedName,
        email: trimmedEmail,
        role: inviteRole,
        assignedBranchId: inviteBranch,
      });
      if (res.status === 'active') {
        setAppointNotice(
          `Appointed ${trimmedName} (${trimmedEmail}) as ${inviteRole === 'cashier' ? 'Cashier' : 'Manager'}. They can now log in using their email and their full name as the security question.`
        );
      } else {
        setAppointNotice(
          `Saved ${inviteRole} appointment for ${trimmedName} (${trimmedEmail}). Because this email already has an existing account, they will verify their name security question and sign in with their existing account.`
        );
      }
      setStaffName('');
      setInviteEmail('');
    } catch (err) {
      setAppointError(
        err instanceof Error ? err.message : 'Failed to appoint staff member. Please try again.'
      );
    } finally {
      setInviting(false);
    }
  };

  const handleEnablePush = async () => {
    const res = await requestPushPermission();
    setPushPerm(res);
    if (res === 'granted') {
      await updateUserSecuritySettings(user.uid, { pushNotificationsEnabled: true });
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Multi-Factor Authentication (TOTP 2FA) */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-teal-700/10 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Owner Multi-Factor Authentication (TOTP 2FA)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Require a 6-digit authenticator app code when signing in as Owner.
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap ${
                security?.mfaEnabled
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {security?.mfaEnabled ? 'MFA Active' : 'Not Enabled'}
            </span>
          </div>

          {!enrollingMfa && !security?.mfaEnabled && (
            <button
              type="button"
              onClick={() => void startMfaEnrollment()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              Set Up Authenticator App (2FA)
            </button>
          )}

          {enrollingMfa && (
            <form onSubmit={(e) => void confirmMfaEnrollment(e)} className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                {qrUrl && (
                  <img
                    src={qrUrl}
                    alt="TOTP MFA QR Code"
                    className="w-36 h-36 rounded-lg border border-slate-200 bg-white p-1.5 shrink-0"
                  />
                )}
                <div className="space-y-2 text-xs">
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    1. Scan this QR code in Google Authenticator, Authy, or 1Password.
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Or copy the setup key manually:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-md text-slate-800 dark:text-slate-200 break-all">
                      {pendingSecret}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(pendingSecret);
                        setCopiedSecret(true);
                      }}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                      title="Copy setup key"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {copiedSecret && (
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">
                      Setup key copied
                    </span>
                  )}
                </div>
              </div>

              {mfaError && (
                <p className="text-xs text-red-600 dark:text-red-400">{mfaError}</p>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="Enter 6-digit code to activate"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  Verify &amp; Enable
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollingMfa(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {security?.mfaEnabled && (
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  Backup codes remaining: <strong className="font-mono">{security.backupCodes.length}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void disableMfa()}
                  className="text-red-600 dark:text-red-400 font-medium hover:underline cursor-pointer"
                >
                  Disable MFA
                </button>
              </div>

              {freshBackupCodes.length > 0 && (
                <div className="rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                    Save these single-use backup recovery codes:
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-slate-800 dark:text-slate-200">
                    {freshBackupCodes.map((code) => (
                      <span key={code}>{code}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Push Notifications Row */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Bell className="w-4 h-4 text-slate-500" />
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Low-Stock Push Notifications
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Browser &amp; PWA alert when checkout drops stock below threshold.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              {pushPerm === 'granted' ? 'Enabled' : pushPerm === 'denied' ? 'Blocked in Browser' : 'Enable Alerts'}
            </button>
          </div>
        </div>

        {/* Store Billing & Tax Settings (Owner Only) */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Store Billing &amp; Receipt Settings
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your role: <strong className="capitalize text-slate-900 dark:text-slate-100">{role}</strong>
              </p>
            </div>
            {storeSaved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Saved
              </span>
            )}
          </div>

          <form onSubmit={(e) => void handleSaveStoreSettings(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Supermarket / Shop Name
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Currency Symbol
                </label>
                <input
                  type="text"
                  required
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Sales Tax / VAT (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  required
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Digital Receipt Footer Message
              </label>
              <input
                type="text"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingStore}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                {savingStore ? 'Saving...' : 'Update Store Settings'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Owner-Only Cashier & Manager Appointment Roster */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Create &amp; Appoint Cashiers and Managers
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only Owners can appoint staff. Staff log in with their email and answer the security question with their appointed full name.
            </p>
          </div>
        </div>

        {appointError && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{appointError}</span>
          </div>
        )}

        {appointNotice && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{appointNotice}</span>
          </div>
        )}

        <form
          onSubmit={(e) => void handleAppointStaff(e)}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 pb-5 border-b border-slate-200 dark:border-slate-800"
        >
          <div className="md:col-span-3">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Full Name (Security Answer)
            </label>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="e.g. Grace Okafor"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Staff Email Address
            </label>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="grace@myshop.com"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Role
            </label>
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'manager' | 'cashier')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="cashier">Cashier (Sell &amp; Receipts only)</option>
              <option value="manager">Manager (Shop Ops, no Team/MFA)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Branch Scope
            </label>
            <select
              value={inviteBranch}
              onChange={(e) => setInviteBranch(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={inviting}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {inviting ? 'Appointing...' : 'Appoint Staff'}
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3">Team Member</th>
                <th className="py-2.5 px-3">Email</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3">Branch Scope</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {staff.map((m) => {
                const linkedInvite = inviteById.get(m.inviteId);
                const memberEmail = m.uid === user.uid ? user.email || '' : linkedInvite?.email || '';

                return (
                  <tr key={m.uid}>
                    <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                      {m.displayName} {m.uid === user.uid && <span className="text-slate-400">(You)</span>}
                    </td>
                    <td className="py-3 px-3 text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                      {memberEmail || '—'}
                    </td>
                    <td className="py-3 px-3 capitalize font-medium text-slate-700 dark:text-slate-300">
                      {m.role}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                      {m.assignedBranchId === 'all'
                        ? 'All Branches'
                        : branches.find((b) => b.id === m.assignedBranchId)?.name || m.assignedBranchId}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`font-semibold ${
                          m.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.status === 'active' ? 'Active' : 'Revoked'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      {m.uid !== store.ownerId && (
                        <div className="inline-flex items-center gap-2">
                          <select
                            value={m.role}
                            onChange={(e) =>
                              void updateStaffMemberRole(
                                store.id,
                                m.uid,
                                { role: e.target.value as 'manager' | 'cashier' },
                                memberEmail
                              )
                            }
                            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                          >
                            <option value="cashier">Cashier</option>
                            <option value="manager">Manager</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              void updateStaffMemberRole(
                                store.id,
                                m.uid,
                                { status: m.status === 'active' ? 'revoked' : 'active' },
                                memberEmail
                              )
                            }
                            className="text-[11px] font-medium text-red-600 hover:underline cursor-pointer"
                          >
                            {m.status === 'active' ? 'Revoke' : 'Restore'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {invites
                .filter((i) => i.status === 'pending')
                .map((inv) => (
                  <tr key={inv.id} className="bg-slate-50/50 dark:bg-slate-950/30">
                    <td className="py-3 px-3 font-medium text-slate-700 dark:text-slate-200">
                      {inv.staffName || 'Pending Staff'}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                      {inv.email}
                    </td>
                    <td className="py-3 px-3 capitalize text-slate-600 dark:text-slate-400">
                      {inv.role}
                    </td>
                    <td className="py-3 px-3 text-slate-500">
                      {inv.assignedBranchId === 'all'
                        ? 'All Branches'
                        : branches.find((b) => b.id === inv.assignedBranchId)?.name || inv.assignedBranchId}
                    </td>
                    <td className="py-3 px-3 text-amber-600 dark:text-amber-400 font-medium">
                      Pending Claim
                    </td>
                    <td className="py-3 px-3 text-right text-[11px] text-slate-400">
                      Awaiting first sign-in
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
