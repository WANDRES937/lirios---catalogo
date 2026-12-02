import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import {
  doc,
  type Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const ADMIN_EMAIL = 'andreschocue99@gmail.com';
const SAVED_OWNER_EMAIL_KEY = 'lirios_last_owner_email';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

const app = initializeApp(firebaseConfig);

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    { experimentalForceLongPolling: true },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = firestoreInstance;
export const auth = getAuth(app);

// Ensure owner stays signed in across browser/tab closes when storage allows it (guarded for iOS WKWebView/Private Mode)
try {
  void setPersistence(auth, browserLocalPersistence).catch(() => {
    // Ignore persistence fallback errors in restricted private browsing modes
  });
} catch {
  // Ignore synchronous persistence errors on restricted iOS webviews
}

export function getSavedOwnerEmail(): string {
  try {
    return localStorage.getItem(SAVED_OWNER_EMAIL_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveOwnerEmail(email?: string | null): void {
  const clean = email?.trim();
  if (!clean) return;
  try {
    localStorage.setItem(SAVED_OWNER_EMAIL_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function clearSavedOwnerEmail(): void {
  try {
    localStorage.removeItem(SAVED_OWNER_EMAIL_KEY);
  } catch {
    // ignore storage errors
  }
}

const basicProvider = new GoogleAuthProvider();

const workspaceProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => {
  workspaceProvider.addScope(scope);
});

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let inFlightBasicSignIn: Promise<User | null> | null = null;
let inFlightWorkspaceSignIn: Promise<{ user: User; accessToken: string } | null> | null = null;

function isBenignPopupCancelError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return (
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/popup-closed-by-user'
  );
}

function getFriendlySignInError(error: unknown): Error {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'auth/popup-blocked') {
    return new Error(
      'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes para este sitio e inténtalo de nuevo.'
    );
  }
  return error instanceof Error
    ? error
    : new Error('No se pudo completar el inicio de sesión con Google.');
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 2500));
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (retryError) {
        if (
          retryError instanceof Error &&
          retryError.message.includes('the client is offline') &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      saveOwnerEmail(user.email);
      if (!isSigningIn) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
}

export async function googleSignInBasic(forceAccountSelect = false): Promise<User | null> {
  if (inFlightBasicSignIn) {
    return inFlightBasicSignIn;
  }
  if (isSigningIn) {
    return null;
  }

  const savedEmail = getSavedOwnerEmail();
  if (forceAccountSelect) {
    basicProvider.setCustomParameters({ prompt: 'select_account' });
  } else if (savedEmail) {
    basicProvider.setCustomParameters({ login_hint: savedEmail });
  } else {
    basicProvider.setCustomParameters({});
  }

  inFlightBasicSignIn = (async () => {
    try {
      isSigningIn = true;
      const result = await signInWithPopup(auth, basicProvider);
      saveOwnerEmail(result.user.email);
      return result.user;
    } catch (error) {
      if (isBenignPopupCancelError(error)) {
        return null;
      }
      throw getFriendlySignInError(error);
    } finally {
      isSigningIn = false;
      inFlightBasicSignIn = null;
    }
  })();

  return inFlightBasicSignIn;
}

export async function googleSignIn(
  forceConsent = false,
  forceAccountSelect = false
): Promise<{ user: User; accessToken: string } | null> {
  if (inFlightWorkspaceSignIn) {
    return inFlightWorkspaceSignIn;
  }
  if (isSigningIn) {
    return null;
  }

  const savedEmail = getSavedOwnerEmail();
  const params: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (forceAccountSelect) {
    params.prompt = 'select_account';
  } else if (forceConsent || !savedEmail) {
    params.prompt = 'consent';
  }
  if (!forceAccountSelect && savedEmail) {
    params.login_hint = savedEmail;
  }
  workspaceProvider.setCustomParameters(params);

  inFlightWorkspaceSignIn = (async () => {
    try {
      isSigningIn = true;
      const result = await signInWithPopup(auth, workspaceProvider);
      saveOwnerEmail(result.user.email);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('No se pudo obtener el token de acceso de Google Workspace.');
      }
      const accessToken = credential.accessToken;

      // Verify granular Google consent actually granted Google Drive access
      try {
        const infoRes = await fetch(
          `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(
            accessToken
          )}`
        );
        if (infoRes.ok) {
          const info = (await infoRes.json()) as { scope?: string };
          const grantedScopes = (info.scope || '').split(/\s+/);
          const hasDriveFile =
            grantedScopes.includes('https://www.googleapis.com/auth/drive.file') ||
            grantedScopes.includes('https://www.googleapis.com/auth/drive');
          if (!hasDriveFile) {
            cachedAccessToken = null;
            throw new Error(
              'Faltó marcar el permiso de Google Drive en la ventana de Google. Vuelve a conectar y marca la casilla «Seleccionar todo» (o todas las casillas de Drive, Sheets y Gmail) antes de pulsar Continuar.'
            );
          }
        }
      } catch (scopeCheckErr) {
        if (
          scopeCheckErr instanceof Error &&
          scopeCheckErr.message.includes('Faltó marcar el permiso')
        ) {
          throw scopeCheckErr;
        }
      }

      cachedAccessToken = accessToken;
      return { user: result.user, accessToken };
    } catch (error) {
      if (isBenignPopupCancelError(error)) {
        return null;
      }
      throw getFriendlySignInError(error);
    } finally {
      isSigningIn = false;
      inFlightWorkspaceSignIn = null;
    }
  })();

  return inFlightWorkspaceSignIn;
}

export function clearWorkspaceToken(): void {
  cachedAccessToken = null;
}

export async function getAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export async function logout(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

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
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
