import { initializeApp, getApps } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_TOKEN_TTL_MS,
  OAUTH_SESSION_STORAGE_KEY,
  TOKEN_EXPIRY_BUFFER_MS,
  parseStoredSession,
  serializeStoredSession,
} from '../utils/authSession';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Explicitly persist the signed-in Firebase account across reloads and installed PWA restarts.
const persistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {
  // Non-fatal in restricted storage environments
});

function buildGoogleProvider(options?: { loginHint?: string; selectAccount?: boolean }) {
  const googleProvider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    googleProvider.addScope(scope);
  }
  const params: Record<string, string> = {};
  if (options?.selectAccount) {
    params.prompt = 'select_account';
  }
  if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  if (Object.keys(params).length > 0) {
    googleProvider.setCustomParameters(params);
  }
  return googleProvider;
}

let isSigningIn = false;
let cachedUid: string | null = null;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

function writeStoredSession(uid: string, email: string, accessToken: string, expiresAt: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        OAUTH_SESSION_STORAGE_KEY,
        serializeStoredSession(uid, email, accessToken, expiresAt)
      );
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

function removeStoredSession(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(OAUTH_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

function restoreStoredTokenForUser(user: User): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(OAUTH_SESSION_STORAGE_KEY);
    const restored = parseStoredSession(raw, user.uid, Date.now());
    if (!restored) {
      if (raw) removeStoredSession();
      return null;
    }
    cachedUid = restored.uid;
    cachedAccessToken = restored.accessToken;
    cachedTokenExpiresAt = restored.expiresAt;
    return restored.accessToken;
  } catch {
    return null;
  }
}

function storeAccessToken(user: User, accessToken: string): void {
  const expiresAt = Date.now() + DEFAULT_TOKEN_TTL_MS;
  cachedUid = user.uid;
  cachedAccessToken = accessToken;
  cachedTokenExpiresAt = expiresAt;
  writeStoredSession(user.uid, user.email || '', accessToken, expiresAt);
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onNeedsReconnect?: (user: User) => void
) {
  let cancelled = false;
  let unsubscribe = () => {};

  void persistenceReady.finally(() => {
    if (cancelled) return;
    unsubscribe = onAuthStateChanged(auth, (user: User | null) => {
      if (user) {
        const memValid =
          cachedUid === user.uid &&
          cachedAccessToken &&
          Date.now() + TOKEN_EXPIRY_BUFFER_MS < cachedTokenExpiresAt;
        if (memValid && cachedAccessToken) {
          onAuthSuccess?.(user, cachedAccessToken);
          return;
        }
        const restored = restoreStoredTokenForUser(user);
        if (restored) {
          onAuthSuccess?.(user, restored);
          return;
        }
        if (!isSigningIn) {
          clearAccessToken();
          if (onNeedsReconnect) {
            onNeedsReconnect(user);
          } else {
            onAuthFailure?.();
          }
        }
      } else {
        clearAccessToken();
        onAuthFailure?.();
      }
    });
  });

  return () => {
    cancelled = true;
    unsubscribe();
  };
}

async function signInWithProvider(
  googleProvider: GoogleAuthProvider
): Promise<{ user: User; accessToken: string }> {
  isSigningIn = true;
  try {
    await persistenceReady;
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in succeeded but no Workspace access token was returned.');
    }
    storeAccessToken(result.user, credential.accessToken);
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  return signInWithProvider(buildGoogleProvider({ selectAccount: true }));
}

export async function reconnectGoogleSession(
  loginHint?: string | null
): Promise<{ user: User; accessToken: string }> {
  return signInWithProvider(
    buildGoogleProvider({ loginHint: loginHint || undefined, selectAccount: false })
  );
}

export function getAccessToken(): string | null {
  const currentUid = auth.currentUser?.uid || cachedUid;
  if (
    cachedAccessToken &&
    (!currentUid || cachedUid === currentUid) &&
    Date.now() + TOKEN_EXPIRY_BUFFER_MS < cachedTokenExpiresAt
  ) {
    return cachedAccessToken;
  }
  if (auth.currentUser) {
    return restoreStoredTokenForUser(auth.currentUser);
  }
  return null;
}

export function clearAccessToken(): void {
  cachedUid = null;
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  removeStoredSession();
}

export async function logout(): Promise<void> {
  clearAccessToken();
  await auth.signOut();
}
