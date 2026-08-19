// ============================================================================
// crypto.js — the zero-knowledge core of AlienWeb Social.
//
// WHY THE VAULT KEY NEVER LEAVES THE BROWSER
// -------------------------------------------------------------------------
// Every secret this app protects (a Telegram session string, and later other
// platforms' credentials) is encrypted client-side, in this module, using a
// key derived from the user's account password via PBKDF2. That derived key
// is only ever held in memory (see src/lib/session.js) and is NEVER sent to
// the server, written to a cookie, or persisted to disk in any form.
//
// The server (see the API contract in README.md) only ever receives and
// stores `ciphertext`, `iv`, and `salt` — opaque bytes it cannot decrypt,
// because it never has the password and never has the key. Even a malicious
// or compromised server operator (including us) cannot recover a user's
// connected accounts. This is what "zero-knowledge" means here: knowledge of
// the plaintext never crosses the network boundary in either direction.
//
// This module uses only the browser's native Web Crypto API
// (`crypto.subtle`) — no third-party crypto library, no extra bytes of trust
// surface between the plaintext and the ciphertext.
// ============================================================================

const PBKDF2_ITERATIONS = 250_000;
const AES_KEY_LENGTH = 256; // bits
const IV_LENGTH = 12; // bytes, standard for AES-GCM
const SALT_LENGTH = 16; // bytes

// ---------------------------------------------------------------------------
// base64 <-> ArrayBuffer helpers
// ---------------------------------------------------------------------------

/** @param {ArrayBuffer|Uint8Array} buffer */
export function bufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** @param {string} base64 @returns {Uint8Array} */
export function base64ToBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Salt generation
// ---------------------------------------------------------------------------

/**
 * Generates a fresh cryptographically random 16-byte salt.
 * @returns {string} base64-encoded salt
 */
export function generateSalt() {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  return bufferToBase64(salt);
}

/**
 * Derives a per-account salt deterministically from the user's email.
 *
 * A PBKDF2 salt does not need to be secret or unpredictable to do its job —
 * its purpose is to make precomputed rainbow-table attacks across many users
 * infeasible by ensuring no two users hash the same password to the same
 * value, not to add entropy an attacker can't otherwise guess. A salt that's
 * unique per-account (as email is, by construction) still fully achieves
 * that, and deriving it from the email means the browser never needs to
 * store or fetch a random salt value to reconstruct the vault key on a new
 * device — the email the user already types at login is enough.
 *
 * The *key* stays strong for the reason it always did: a good password plus
 * 250,000+ PBKDF2 iterations, not salt secrecy.
 *
 * @param {string} email
 * @returns {Promise<string>} base64-encoded 32-byte salt
 */
export async function deriveSaltFromEmail(email) {
  const normalized = email.trim().toLowerCase();
  const encoded = new TextEncoder().encode(normalized);
  const hash = await crypto.subtle.digest('SHA-256', encoded);
  return bufferToBase64(hash);
}

// ---------------------------------------------------------------------------
// Key derivation
// ---------------------------------------------------------------------------

/**
 * Derives a non-extractable AES-GCM 256-bit CryptoKey from the user's
 * password and a salt, via PBKDF2-SHA256. The key is marked
 * `extractable: false` so it is physically impossible to export its raw
 * bytes back out of the browser's crypto subsystem once derived — it can
 * only be used to encrypt/decrypt, never read or serialized.
 *
 * @param {string} password
 * @param {string} saltBase64
 * @returns {Promise<CryptoKey>}
 */
export async function deriveVaultKey(password, saltBase64) {
  const passwordBytes = new TextEncoder().encode(password);
  const salt = base64ToBuffer(saltBase64);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    passwordBytes,
    { name: 'PBKDF2' },
    false, // not extractable
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: AES_KEY_LENGTH },
    false, // extractable: false — the raw key can never leave crypto.subtle
    ['encrypt', 'decrypt']
  );
}

// ---------------------------------------------------------------------------
// Encrypt / decrypt
// ---------------------------------------------------------------------------

/**
 * AES-GCM encrypts a plaintext string with a random 12-byte IV.
 * @param {CryptoKey} cryptoKey
 * @param {string} plaintextString
 * @returns {Promise<{ciphertext: string, iv: string}>} both base64-encoded
 */
export async function encrypt(cryptoKey, plaintextString) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const plaintextBytes = new TextEncoder().encode(plaintextString);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    plaintextBytes
  );

  return {
    ciphertext: bufferToBase64(ciphertextBuffer),
    iv: bufferToBase64(iv),
  };
}

/**
 * AES-GCM decrypts a base64 ciphertext back into the original string.
 * Throws a clear error if the key is wrong or the data is corrupted/tampered
 * with — AES-GCM's authentication tag makes silent wrong-key decryption
 * impossible; a bad key always throws rather than returning garbage.
 *
 * @param {CryptoKey} cryptoKey
 * @param {string} ciphertextBase64
 * @param {string} ivBase64
 * @returns {Promise<string>}
 */
export async function decrypt(cryptoKey, ciphertextBase64, ivBase64) {
  const iv = base64ToBuffer(ivBase64);
  const ciphertextBytes = base64ToBuffer(ciphertextBase64);

  let plaintextBuffer;
  try {
    plaintextBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      cryptoKey,
      ciphertextBytes
    );
  } catch (err) {
    throw new Error(
      'Could not decrypt this data — the vault key is wrong or the data is corrupted.'
    );
  }

  return new TextDecoder().decode(plaintextBuffer);
}
