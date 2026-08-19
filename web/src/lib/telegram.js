// ============================================================================
// telegram.js — thin wrapper around GramJS (the `telegram` npm package),
// Telegram's real MTProto client library, running entirely in the browser.
//
// This is NOT a reverse-engineered API — GramJS speaks Telegram's official
// MTProto protocol, the same one Telegram Desktop and Telegram Web use.
// Third-party clients are explicitly supported by Telegram via free
// api_id/api_hash credentials from https://my.telegram.org/apps.
//
// Everything in this module runs client-side: the login handshake (phone ->
// OTP -> optional 2FA password) and all chat/message fetching happen in the
// user's browser. The resulting session string is handed back to the caller
// (dashboard.js), which encrypts it with the user's vault key (lib/crypto.js)
// BEFORE it is ever sent to our server. This module itself never talks to
// our backend — only to Telegram's servers.
// ============================================================================

import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';

/**
 * Reads the app-level Telegram API credentials from Vite env vars.
 * These are obtained ONCE by the AlienWeb operator from my.telegram.org —
 * they identify the *application*, not the end user, and are safe to ship
 * in a public frontend bundle (this is how every third-party Telegram
 * client, official or not, works).
 *
 * @returns {{apiId: number|null, apiHash: string|null, configured: boolean}}
 */
export function getTelegramConfig() {
  const rawApiId = import.meta.env.VITE_TG_API_ID;
  const apiHash = import.meta.env.VITE_TG_API_HASH;
  const configured = Boolean(rawApiId && apiHash);

  return {
    apiId: configured ? Number(rawApiId) : null,
    apiHash: configured ? apiHash : null,
    configured,
  };
}

/** Human-readable message to show when credentials aren't set up yet. */
export const TELEGRAM_NOT_CONFIGURED_MESSAGE =
  "Telegram login isn't configured yet — the site owner needs to add API credentials.";

/**
 * Constructs a GramJS TelegramClient bound to a (possibly empty) session
 * string. `useWSS: true` tells GramJS to connect over WebSockets, which is
 * the transport that actually works from inside a browser tab (browsers
 * can't open raw TCP sockets, which is GramJS's default outside the
 * browser).
 *
 * @param {number} apiId
 * @param {string} apiHash
 * @param {string} [sessionString]
 * @returns {TelegramClient}
 */
export function createClient(apiId, apiHash, sessionString = '') {
  return new TelegramClient(new StringSession(sessionString), apiId, apiHash, {
    connectionRetries: 5,
    useWSS: true,
  });
}

/**
 * Drives GramJS's login handshake: phone number -> Telegram sends an OTP to
 * the user's phone/Telegram app -> onCodeRequested() resolves with the code
 * the user typed -> (only if the account has 2FA enabled) onPasswordRequested()
 * resolves with their cloud password -> connected.
 *
 * The callback shape mirrors what GramJS's own `client.start()` expects
 * (phoneNumber / phoneCode / password / onError), just adapted so the UI
 * layer can `await` user input instead of GramJS calling raw prompts.
 *
 * @param {Object} params
 * @param {number} params.apiId
 * @param {string} params.apiHash
 * @param {string} params.phoneNumber - E.164-ish phone number, e.g. "+15551234567"
 * @param {() => Promise<string>} params.onCodeRequested - resolve with the OTP code the user received
 * @param {() => Promise<string>} params.onPasswordRequested - resolve with the user's 2FA cloud password; only called if 2FA is enabled
 * @param {(err: Error) => void} [params.onError] - called for non-fatal errors GramJS reports mid-flow (e.g. a mistyped code), which it will then retry
 * @returns {Promise<{client: TelegramClient, sessionString: string}>}
 */
export async function startLogin({
  apiId,
  apiHash,
  phoneNumber,
  onCodeRequested,
  onPasswordRequested,
  onError,
}) {
  const client = createClient(apiId, apiHash, '');

  try {
    await client.start({
      phoneNumber: async () => phoneNumber,
      phoneCode: async () => onCodeRequested(),
      password: async () => onPasswordRequested(),
      onError: (err) => {
        if (onError) onError(err);
        else console.error('Telegram login error:', err);
      },
    });
  } catch (err) {
    try {
      await client.disconnect();
    } catch {
      // best-effort cleanup
    }
    throw err;
  }

  const sessionString = client.session.save();
  return { client, sessionString };
}

/**
 * Reconnects a GramJS client from a previously-saved (and, before this
 * point, decrypted) session string. Used to restore a connection to an
 * already-linked Telegram account without going through the login flow
 * again.
 *
 * @param {number} apiId
 * @param {string} apiHash
 * @param {string} sessionString
 * @returns {Promise<TelegramClient>}
 */
export async function connectWithSession(apiId, apiHash, sessionString) {
  const client = createClient(apiId, apiHash, sessionString);
  await client.connect();
  return client;
}

/**
 * @param {TelegramClient} client
 * @param {number} [limit=30]
 * @returns {Promise<Array<{id: string, name: string, unreadCount: number, lastMessage: string, lastMessageDate: string|null}>>}
 */
export async function fetchDialogs(client, limit = 30) {
  const dialogs = await client.getDialogs({ limit });

  return dialogs.map((dialog) => ({
    id: dialog.id ? dialog.id.toString() : null,
    name: dialog.name || dialog.title || 'Unknown',
    unreadCount: dialog.unreadCount || 0,
    lastMessage: dialog.message?.message || '',
    lastMessageDate: dialog.message?.date
      ? new Date(dialog.message.date * 1000).toISOString()
      : null,
  }));
}

/**
 * @param {TelegramClient} client
 * @param {string} dialogId - id string as returned by fetchDialogs()
 * @param {number} [limit=50]
 * @returns {Promise<Array<{id: number, text: string, date: string|null, outgoing: boolean, senderName: string}>>}
 */
export async function fetchMessages(client, dialogId, limit = 50) {
  const messages = await client.getMessages(dialogId, { limit });

  return messages.map((msg) => ({
    id: msg.id,
    text: msg.message || '',
    date: msg.date ? new Date(msg.date * 1000).toISOString() : null,
    outgoing: Boolean(msg.out),
    // Sender resolution is best-effort: GramJS caches entities it resolves
    // while fetching messages, so `msg.sender` is often populated
    // synchronously here without an extra round trip. When it isn't, we
    // fall back to a generic label rather than making a request per message.
    senderName:
      msg.sender?.firstName ||
      msg.sender?.title ||
      (msg.sender?.username ? `@${msg.sender.username}` : null) ||
      (msg.out ? 'You' : 'Unknown'),
  }));
}
