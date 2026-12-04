import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

function cleanEnvValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  value = value.replace(
    /^(?:["']?(?:apiKey|authDomain|projectId|storageBucket|messagingSenderId|appId|firestoreDatabaseId|VITE_FIREBASE_[A-Z0-9_]+)["']?\s*[:=]\s*)/i,
    ''
  );
  value = value.trim().replace(/[,;]+$/, '').trim();
  value = value.replace(/^(['"])(.*)\1$/, '$2').trim();
  return value;
}

const configModules = import.meta.glob<{ default?: FirebaseAppletConfig } & FirebaseAppletConfig>(
  '../../firebase-applet-config.json',
  { eager: true }
);
const fileConfigModule = configModules['../../firebase-applet-config.json'];
const fileConfig: Partial<FirebaseAppletConfig> =
  fileConfigModule?.default ?? fileConfigModule ?? {};

const rawAuthDomain =
  cleanEnvValue(fileConfig.authDomain) || cleanEnvValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN);
const rawFirestoreDbId =
  cleanEnvValue(fileConfig.firestoreDatabaseId) ||
  cleanEnvValue(import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID);
const rawStorageBucket =
  cleanEnvValue(fileConfig.storageBucket) ||
  cleanEnvValue(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET);

const projectId =
  cleanEnvValue(fileConfig.projectId) || cleanEnvValue(import.meta.env.VITE_FIREBASE_PROJECT_ID);
const appId =
  cleanEnvValue(fileConfig.appId) || cleanEnvValue(import.meta.env.VITE_FIREBASE_APP_ID);
const apiKey =
  cleanEnvValue(fileConfig.apiKey) || cleanEnvValue(import.meta.env.VITE_FIREBASE_API_KEY);
const authDomain = rawAuthDomain || (projectId ? `${projectId}.firebaseapp.com` : '');
const firestoreDatabaseId = rawFirestoreDbId || '(default)';
const storageBucket = rawStorageBucket || (projectId ? `${projectId}.firebasestorage.app` : '');
const messagingSenderId =
  cleanEnvValue(fileConfig.messagingSenderId) ||
  cleanEnvValue(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID);

export const firebaseConfig: FirebaseAppletConfig = {
  projectId,
  appId,
  apiKey,
  authDomain,
  firestoreDatabaseId,
  storageBucket,
  messagingSenderId,
  measurementId: cleanEnvValue(fileConfig.measurementId),
  oAuthClientId: cleanEnvValue(fileConfig.oAuthClientId),
  recaptchaSiteKey: cleanEnvValue(fileConfig.recaptchaSiteKey),
};

export const missingFirebaseEnvVars: string[] = [
  !apiKey ? 'VITE_FIREBASE_API_KEY' : '',
  !projectId ? 'VITE_FIREBASE_PROJECT_ID' : '',
  !appId ? 'VITE_FIREBASE_APP_ID' : '',
  !authDomain ? 'VITE_FIREBASE_AUTH_DOMAIN' : '',
  !messagingSenderId ? 'VITE_FIREBASE_MESSAGING_SENDER_ID' : '',
].filter(Boolean);

export const usingDefaultFirebaseEnvVars: string[] = [
  !rawStorageBucket ? 'VITE_FIREBASE_STORAGE_BUCKET' : '',
  !rawFirestoreDbId ? 'VITE_FIREBASE_FIRESTORE_DATABASE_ID' : '',
].filter(Boolean);

export const isUsingDefaultFirestoreDb = !rawFirestoreDbId;

export const isFirebaseConfigured = Boolean(apiKey && projectId && appId);

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let initErrorMessage: string | null = null;

if (isFirebaseConfigured) {
  try {
    appInstance =
      getApps().find((existingApp) => existingApp.name === '[DEFAULT]') ||
      initializeApp(firebaseConfig);

    try {
      dbInstance = initializeFirestore(
        appInstance,
        {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);
    }

    authInstance = getAuth(appInstance);
  } catch (err) {
    initErrorMessage = err instanceof Error ? err.message : String(err);
  }
}

const apiKeyLooksInvalid = Boolean(
  apiKey &&
    (!apiKey.startsWith('AIza') ||
      apiKey.includes(':') ||
      /["'\s,;]/.test(apiKey) ||
      initErrorMessage?.includes('invalid-api-key'))
);

export const invalidFirebaseEnvVars: string[] = [
  apiKeyLooksInvalid ? 'VITE_FIREBASE_API_KEY' : '',
  rawAuthDomain && (rawAuthDomain.includes('://') || /\s/.test(rawAuthDomain))
    ? 'VITE_FIREBASE_AUTH_DOMAIN'
    : '',
  projectId && /[\s:/]/.test(projectId) ? 'VITE_FIREBASE_PROJECT_ID' : '',
  messagingSenderId && !/^\d+$/.test(messagingSenderId)
    ? 'VITE_FIREBASE_MESSAGING_SENDER_ID'
    : '',
  appId && !/^\d+:\d+:(web|android|ios):[a-zA-Z0-9]+$/.test(appId)
    ? 'VITE_FIREBASE_APP_ID'
    : '',
  rawFirestoreDbId && /[\s/]/.test(rawFirestoreDbId)
    ? 'VITE_FIREBASE_FIRESTORE_DATABASE_ID'
    : '',
].filter(Boolean);

export const firebaseConfigDiagnostic: string | null = apiKey
  ? apiKey.includes(':')
    ? 'VITE_FIREBASE_API_KEY contains ":" — make sure you did not paste the App ID (1:...) or include "apiKey":.'
    : !apiKey.startsWith('AIza')
      ? 'VITE_FIREBASE_API_KEY should start with "AIza" (without quotes, spaces, or commas).'
      : initErrorMessage?.includes('invalid-api-key')
        ? 'Firebase rejected VITE_FIREBASE_API_KEY. Copy only the raw AIza... key from Firebase Console → Project settings → General → Your apps.'
        : null
  : null;

export const firebaseInitError = initErrorMessage;
export const db = dbInstance as Firestore;
export const auth = authInstance as Auth;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = authInstance?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (!isFirebaseConfigured || !dbInstance) {
    return false;
  }
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
      return false;
    }
    // Other errors (such as permission-denied before login) still confirm connectivity
    return true;
  }
}

if (isFirebaseConfigured && dbInstance) {
  void testConnection();
}
