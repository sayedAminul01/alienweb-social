// ============================================================================
// session.js — auth token and vault-key state.
//
// Two very different secrets live here, and they are handled very
// differently on purpose:
//
// 1. The JWT (auth token) — proves who the user is to the API. It's kept in
//    a module-level variable AND mirrored to `sessionStorage` so a page
//    refresh doesn't force a re-login. sessionStorage is used instead of
//    localStorage because it's cleared the moment the tab/browser closes,
//    which is the right lifetime for a security-sensitive session token.
//
// 2. The vault key (the AES-GCM CryptoKey derived from the user's password,
//    see lib/crypto.js) — this is what protects the user's connected
//    accounts. It lives ONLY in a module-level JS variable. It is never
//    written to sessionStorage, localStorage, a cookie, or anywhere else
//    that survives a page reload. This is intentional: if it could be
//    trivially restored after a refresh without the password, it would
//    defeat the entire point of deriving it from the password in the first
//    place. The tradeoff is that a refresh "locks the vault" — the UI must
//    prompt the user to re-enter their password to re-derive the key (see
//    dashboard.js's unlock flow). This mirrors how Bitwarden and similar
//    zero-knowledge password managers behave.
// ============================================================================

import * as api from './api.js';

const TOKEN_STORAGE_KEY = 'aw_social_token';
const USER_STORAGE_KEY = 'aw_social_user';

/** @type {string|null} */
let inMemoryToken = null;

/** @type {object|null} */
let inMemoryUser = null;

/** @type {CryptoKey|null} — NEVER persisted. See module comment above. */
let inMemoryVaultKey = null;

// ---------------------------------------------------------------------------
// Bootstrap from sessionStorage on module load (survives a refresh, not a
// tab close). The vault key is deliberately NOT restored here — it cannot
// be, because it was never stored.
// ---------------------------------------------------------------------------
try {
  const storedToken = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  const storedUser = sessionStorage.getItem(USER_STORAGE_KEY);
  if (storedToken) inMemoryToken = storedToken;
  if (storedUser) inMemoryUser = JSON.parse(storedUser);
} catch {
  // sessionStorage unavailable (e.g. private mode edge cases) — fall back to
  // memory-only; the user will just need to log in again on refresh.
}

// ---------------------------------------------------------------------------
// Auth token + user
// ---------------------------------------------------------------------------

/**
 * Records a successful login/signup: token + user go to memory and
 * sessionStorage. Does NOT touch the vault key — call setVaultKey separately.
 * @param {string} token
 * @param {object} user
 */
export function setAuth(token, user) {
  inMemoryToken = token;
  inMemoryUser = user;
  try {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Non-fatal: session just won't survive a refresh.
  }
}

/** @returns {string|null} */
export function getToken() {
  return inMemoryToken;
}

/** @returns {object|null} */
export function getUser() {
  return inMemoryUser;
}

/** @returns {boolean} */
export function isLoggedIn() {
  return Boolean(inMemoryToken);
}

/**
 * Clears everything: token, user, and vault key. Used on explicit logout.
 */
export function logout() {
  inMemoryToken = null;
  inMemoryUser = null;
  inMemoryVaultKey = null;
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Vault key — memory-only, see module comment above.
// ---------------------------------------------------------------------------

/** @param {CryptoKey} key */
export function setVaultKey(key) {
  inMemoryVaultKey = key;
}

/** @returns {CryptoKey|null} */
export function getVaultKey() {
  return inMemoryVaultKey;
}

/** @returns {boolean} */
export function isVaultUnlocked() {
  return inMemoryVaultKey !== null;
}

/**
 * "Locks" the vault by discarding the in-memory key, without logging the
 * user out of the API. Not currently wired to any UI action, but exposed
 * for completeness (e.g. a future explicit "Lock" button).
 */
export function clearVaultKey() {
  inMemoryVaultKey = null;
}

// ---------------------------------------------------------------------------
// login() / signup() — call the API (via lib/api.js) then record the
// resulting token + user via setAuth(). These do NOT touch the vault key;
// callers (signup.js / login.js) are responsible for deriving it separately
// via lib/crypto.js and calling setVaultKey() themselves, since the vault
// key derivation is a purely local operation that doesn't belong on the
// network-facing api.js module.
// ---------------------------------------------------------------------------

/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<object>} the user object
 */
export async function signup(email, password) {
  const { token, user } = await api.signup(email, password);
  setAuth(token, user);
  return user;
}

/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<object>} the user object
 */
export async function login(email, password) {
  const { token, user } = await api.login(email, password);
  setAuth(token, user);
  return user;
}
