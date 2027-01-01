import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isStoredSessionValid,
  parseStoredSession,
  resolveAuthViewState,
  serializeStoredSession,
  TOKEN_EXPIRY_BUFFER_MS,
} from './authSession.ts';

test('parseStoredSession restores a valid matching session across reload', () => {
  const now = 1_700_000_000_000;
  const raw = serializeStoredSession('uid-123', 'doc@clinic.com', 'tok-abc', now + 600_000);
  const restored = parseStoredSession(raw, 'uid-123', now);
  assert.deepEqual(restored, {
    uid: 'uid-123',
    email: 'doc@clinic.com',
    accessToken: 'tok-abc',
    expiresAt: now + 600_000,
  });
});

test('parseStoredSession rejects session belonging to a different Firebase user', () => {
  const now = 1_700_000_000_000;
  const raw = serializeStoredSession('uid-other', 'other@clinic.com', 'tok-xyz', now + 600_000);
  assert.equal(parseStoredSession(raw, 'uid-123', now), null);
});

test('parseStoredSession rejects expired tokens and tokens inside safety buffer', () => {
  const now = 1_700_000_000_000;
  const expired = serializeStoredSession('uid-123', 'doc@clinic.com', 'tok-old', now - 1);
  assert.equal(parseStoredSession(expired, 'uid-123', now), null);

  const nearExpiry = serializeStoredSession(
    'uid-123',
    'doc@clinic.com',
    'tok-soon',
    now + TOKEN_EXPIRY_BUFFER_MS - 1
  );
  assert.equal(parseStoredSession(nearExpiry, 'uid-123', now), null);
});

test('parseStoredSession handles malformed JSON and missing fields safely', () => {
  const now = 1_700_000_000_000;
  assert.equal(parseStoredSession('{bad json', 'uid-123', now), null);
  assert.equal(parseStoredSession('null', 'uid-123', now), null);
  assert.equal(parseStoredSession(JSON.stringify({ uid: 'uid-123' }), 'uid-123', now), null);
  assert.equal(parseStoredSession('', 'uid-123', now), null);
});

test('isStoredSessionValid rejects blank access token', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    isStoredSessionValid(
      { uid: 'uid-123', email: 'doc@clinic.com', accessToken: '   ', expiresAt: now + 600_000 },
      'uid-123',
      now
    ),
    false
  );
});

test('resolveAuthViewState keeps Firebase user signed in until explicit logout', () => {
  assert.equal(
    resolveAuthViewState({ hasFirebaseUser: false, hasValidAccessToken: false }),
    'signed-out'
  );
  assert.equal(
    resolveAuthViewState({ hasFirebaseUser: false, hasValidAccessToken: true }),
    'signed-out'
  );
  assert.equal(
    resolveAuthViewState({ hasFirebaseUser: true, hasValidAccessToken: false }),
    'needs-reconnect'
  );
  assert.equal(
    resolveAuthViewState({ hasFirebaseUser: true, hasValidAccessToken: true }),
    'authenticated'
  );
});
