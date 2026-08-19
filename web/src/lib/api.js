// ============================================================================
// api.js — thin fetch wrapper around the AlienWeb Social backend API.
//
// Talks only in ciphertext for anything vault-related: every function here
// that touches `/api/vault` sends/receives opaque {ciphertext, iv, salt}
// fields produced by lib/crypto.js. This module has no idea what's inside
// them and never will — that's the whole point (see lib/crypto.js).
//
// Base URL is configurable via VITE_API_BASE_URL so the same build can be
// pointed at localhost during development and the real Render URL in
// production, per the documented API contract.
// ============================================================================

import { getToken } from './session.js';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000';

/**
 * Core request helper: builds the URL, attaches the Authorization header
 * when a token is present, and throws a readable Error on non-2xx
 * responses (parsing the `{error: "message"}` JSON body when possible).
 *
 * @param {string} path e.g. '/api/vault'
 * @param {RequestInit} [options]
 * @returns {Promise<any>} parsed JSON body, or null for 204 responses
 */
async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };

  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  } catch (err) {
    throw new Error(`Could not reach the server (${BASE_URL}). Check your connection and try again.`);
  }

  if (response.status === 204) {
    return null;
  }

  let body = null;
  const text = await response.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      // Non-JSON body (unexpected) — fall through, body stays null.
    }
  }

  if (!response.ok) {
    const message = (body && body.error) || `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return body;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{token: string, user: {id: string, email: string, is_pro: boolean}}>}
 */
export function signup(email, password) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{token: string, user: {id: string, email: string, is_pro: boolean}}>}
 */
export function login(email, password) {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

/**
 * @returns {Promise<{id: string, email: string, is_pro: boolean}>}
 */
export function getMe() {
  return request('/api/auth/me', { method: 'GET' });
}

// ---------------------------------------------------------------------------
// Vault
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} VaultItem
 * @property {string} id
 * @property {string} platform
 * @property {string} label
 * @property {string} ciphertext
 * @property {string} iv
 * @property {string} salt
 * @property {string} created_at
 * @property {string} updated_at
 */

/** @returns {Promise<VaultItem[]>} */
export function getVault() {
  return request('/api/vault', { method: 'GET' });
}

/**
 * @param {{platform: string, label: string, ciphertext: string, iv: string, salt: string}} item
 * @returns {Promise<VaultItem>}
 */
export function createVaultItem(item) {
  return request('/api/vault', {
    method: 'POST',
    body: JSON.stringify(item),
  });
}

/**
 * @param {string} id
 * @param {{ciphertext: string, iv: string, salt: string}} item
 * @returns {Promise<VaultItem>}
 */
export function updateVaultItem(id, item) {
  return request(`/api/vault/${id}`, {
    method: 'PUT',
    body: JSON.stringify(item),
  });
}

/**
 * @param {string} id
 * @returns {Promise<null>}
 */
export function deleteVaultItem(id) {
  return request(`/api/vault/${id}`, { method: 'DELETE' });
}
