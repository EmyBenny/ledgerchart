import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signOut,
  updateProfile,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export function normalizeStaffEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeStaffName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashStaffEmail(email: string): Promise<string> {
  return sha256Hex(`lc-email:${normalizeStaffEmail(email)}`);
}

export async function hashStaffNameAnswer(email: string, staffName: string): Promise<string> {
  return sha256Hex(
    `lc-name:${normalizeStaffEmail(email)}::${normalizeStaffName(staffName)}`
  );
}

export async function deriveStaffCredential(
  email: string,
  staffName: string,
  inviteId: string
): Promise<string> {
  const digest = await sha256Hex(
    `lc-auth:${normalizeStaffEmail(email)}::${normalizeStaffName(staffName)}::${inviteId}`
  );
  return `LC!${digest.slice(0, 28)}a9`;
}

export async function provisionStaffAuthAccount(
  email: string,
  staffName: string,
  inviteId: string
): Promise<{ uid: string | null; emailAlreadyInUse: boolean }> {
  const appName = 'ledgercart-staff-provisioner';
  const secondaryApp =
    getApps().find((a) => a.name === appName) || initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  await setPersistence(secondaryAuth, inMemoryPersistence);

  const normalizedEmail = normalizeStaffEmail(email);
  const credential = await deriveStaffCredential(normalizedEmail, staffName, inviteId);

  try {
    const userCred = await createUserWithEmailAndPassword(
      secondaryAuth,
      normalizedEmail,
      credential
    );
    await updateProfile(userCred.user, {
      displayName: staffName.trim(),
    });
    return { uid: userCred.user.uid, emailAlreadyInUse: false };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/email-already-in-use') {
      return { uid: null, emailAlreadyInUse: true };
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email & Password sign-in must be enabled in Firebase Console (Authentication → Sign-in method → Email/Password) before appointing staff accounts.'
      );
    }
    throw err;
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore cleanup signout error
    }
  }
}
