export interface StoredOAuthSession {
  uid: string;
  email: string;
  accessToken: string;
  expiresAt: number;
}

export const OAUTH_SESSION_STORAGE_KEY = 'dentadesk_oauth_session';
export const TOKEN_EXPIRY_BUFFER_MS = 30_000;
export const DEFAULT_TOKEN_TTL_MS = 55 * 60 * 1000;

export function isStoredSessionValid(
  session: StoredOAuthSession | null | undefined,
  expectedUid: string | null | undefined,
  nowMs: number = Date.now(),
  bufferMs: number = TOKEN_EXPIRY_BUFFER_MS
): session is StoredOAuthSession {
  if (!session || !expectedUid) return false;
  if (typeof session.uid !== 'string' || session.uid !== expectedUid) return false;
  if (typeof session.accessToken !== 'string' || session.accessToken.trim().length === 0) {
    return false;
  }
  if (typeof session.expiresAt !== 'number' || !Number.isFinite(session.expiresAt)) {
    return false;
  }
  return nowMs + bufferMs < session.expiresAt;
}

export function parseStoredSession(
  raw: string | null | undefined,
  expectedUid: string | null | undefined,
  nowMs: number = Date.now()
): StoredOAuthSession | null {
  if (!raw || !expectedUid) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOAuthSession>;
    if (
      typeof parsed?.uid !== 'string' ||
      typeof parsed?.accessToken !== 'string' ||
      typeof parsed?.expiresAt !== 'number'
    ) {
      return null;
    }
    const candidate: StoredOAuthSession = {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : '',
      accessToken: parsed.accessToken,
      expiresAt: parsed.expiresAt,
    };
    return isStoredSessionValid(candidate, expectedUid, nowMs) ? candidate : null;
  } catch {
    return null;
  }
}

export function serializeStoredSession(
  uid: string,
  email: string,
  accessToken: string,
  expiresAt: number
): string {
  const payload: StoredOAuthSession = { uid, email, accessToken, expiresAt };
  return JSON.stringify(payload);
}

export function resolveAuthViewState(params: {
  hasFirebaseUser: boolean;
  hasValidAccessToken: boolean;
}): 'signed-out' | 'needs-reconnect' | 'authenticated' {
  if (!params.hasFirebaseUser) return 'signed-out';
  return params.hasValidAccessToken ? 'authenticated' : 'needs-reconnect';
}
