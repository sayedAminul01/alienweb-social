// ============================================================================
// dashboard.js — the main app: unlock flow, connected-accounts list,
// "Connect Telegram" login flow, and the unified (read-only) inbox.
//
// Every Telegram session string this page ever handles in plaintext exists
// only in this tab's memory, for as long as the tab is open, and is
// re-derived/re-decrypted using a key that itself never leaves the browser.
// See lib/crypto.js and lib/session.js for the architectural reasoning.
// ============================================================================

import './style.css';
import { initThemeToggle } from './lib/theme.js';
import { isLoggedIn, getUser, getVaultKey, setVaultKey, logout } from './lib/session.js';
import { deriveSaltFromEmail, deriveVaultKey, encrypt, decrypt } from './lib/crypto.js';
import { getMe, getVault, createVaultItem } from './lib/api.js';
import {
  getTelegramConfig,
  startLogin,
  connectWithSession,
  fetchDialogs,
  fetchMessages,
} from './lib/telegram.js';

initThemeToggle();

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------
const userEmailEl = document.getElementById('user-email');
const logoutBtn = document.getElementById('logout-btn');

const unlockScreen = document.getElementById('unlock-screen');
const unlockForm = document.getElementById('unlock-form');
const unlockPasswordInput = document.getElementById('unlock-password');
const unlockError = document.getElementById('unlock-error');
const unlockBtn = document.getElementById('unlock-btn');

const appContent = document.getElementById('app-content');
const tgNotConfiguredNotice = document.getElementById('tg-not-configured');
const globalError = document.getElementById('global-error');

const accountListEl = document.getElementById('account-list');
const connectTelegramBtn = document.getElementById('connect-telegram-btn');

const inboxLoading = document.getElementById('inbox-loading');
const inboxEmpty = document.getElementById('inbox-empty');
const inboxSplit = document.getElementById('inbox-split');
const dialogListEl = document.getElementById('dialog-list');
const messageHeadTitle = document.getElementById('message-head-title');
const messagePane = document.getElementById('message-pane');

const adSlotContainer = document.getElementById('ad-slot-container');

// Connect Telegram modal
const connectModalBackdrop = document.getElementById('connect-modal-backdrop');
const connectModalError = document.getElementById('connect-modal-error');
const phoneStep = document.getElementById('phone-step');
const codeStep = document.getElementById('code-step');
const passwordStep = document.getElementById('password-step');
const connectingStep = document.getElementById('connecting-step');
const phoneInput = document.getElementById('phone-input');
const codeInput = document.getElementById('code-input');
const tgPasswordInput = document.getElementById('tg-password-input');
const phoneCancelBtn = document.getElementById('phone-cancel-btn');
const codeCancelBtn = document.getElementById('code-cancel-btn');
const passwordCancelBtn = document.getElementById('password-cancel-btn');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let vaultItems = [];
/** @type {Array<{vaultId: string, label: string, sessionString: string, client: import('telegram').TelegramClient|null, dialogs: any[]|null}>} */
let accounts = [];
let activeAccountIndex = -1;
let activeDialogId = null;

/** Pending resolvers for the in-flight Telegram login handshake (see wireConnectFlow). */
const pending = { codeResolve: null, codeReject: null, passwordResolve: null, passwordReject: null };

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

if (!isLoggedIn()) {
  window.location.href = '/login.html';
} else {
  logoutBtn.addEventListener('click', () => {
    logout();
    window.location.href = '/login.html';
  });

  const user = getUser();
  if (user) {
    userEmailEl.textContent = user.email;
    userEmailEl.style.display = 'inline-block';
  }

  if (getVaultKey()) {
    initApp();
  } else {
    unlockScreen.style.display = 'flex';
  }
}

// ---------------------------------------------------------------------------
// Unlock flow — re-enter password to re-derive the vault key locally.
// No API call is made here beyond the vault fetch we need anyway; the
// vault itself (via a test decrypt) is what tells us whether the password
// was right, since AES-GCM throws rather than silently decrypting garbage.
// ---------------------------------------------------------------------------
unlockForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideUnlockError();

  const user = getUser();
  if (!user) {
    showUnlockError('Your session has expired. Please log in again.');
    setTimeout(() => (window.location.href = '/login.html'), 1200);
    return;
  }

  const password = unlockPasswordInput.value;
  unlockBtn.disabled = true;
  unlockBtn.textContent = 'Unlocking…';

  try {
    const salt = await deriveSaltFromEmail(user.email);
    const candidateKey = await deriveVaultKey(password, salt);

    const items = await getVault();
    const firstTelegramItem = items.find((item) => item.platform === 'telegram');
    if (firstTelegramItem) {
      // Throws if the password (and therefore the key) is wrong.
      await decrypt(candidateKey, firstTelegramItem.ciphertext, firstTelegramItem.iv);
    }

    setVaultKey(candidateKey);
    unlockScreen.style.display = 'none';
    await initApp(items);
  } catch (err) {
    showUnlockError('Incorrect password — could not unlock your vault.');
    unlockBtn.disabled = false;
    unlockBtn.textContent = 'Unlock';
  }
});

function showUnlockError(message) {
  unlockError.textContent = message;
  unlockError.style.display = 'block';
}
function hideUnlockError() {
  unlockError.style.display = 'none';
}

// ---------------------------------------------------------------------------
// Main app init
// ---------------------------------------------------------------------------

/** @param {Array} [prefetchedVaultItems] */
async function initApp(prefetchedVaultItems) {
  appContent.style.display = 'block';

  const tgConfig = getTelegramConfig();
  if (!tgConfig.configured) {
    tgNotConfiguredNotice.style.display = 'block';
    connectTelegramBtn.disabled = true;
  }

  // Free-tier ad slot: only rendered when is_pro is false.
  try {
    const me = await getMe();
    renderAdSlot(me.is_pro);
  } catch (err) {
    console.error('Could not load account status:', err);
  }

  try {
    vaultItems = prefetchedVaultItems || (await getVault());
  } catch (err) {
    showGlobalError(`Could not load your connected accounts: ${err.message}`);
    vaultItems = [];
  }

  const telegramItems = vaultItems.filter((item) => item.platform === 'telegram');
  const vaultKey = getVaultKey();

  accounts = [];
  for (const item of telegramItems) {
    try {
      const sessionString = await decrypt(vaultKey, item.ciphertext, item.iv);
      accounts.push({
        vaultId: item.id,
        label: item.label,
        sessionString,
        client: null,
        dialogs: null,
      });
    } catch (err) {
      console.error(`Could not decrypt vault item ${item.id}:`, err);
      showGlobalError(
        'One of your connected accounts could not be decrypted and was skipped. It may be corrupted.'
      );
    }
  }

  renderAccountList();

  if (accounts.length > 0) {
    await selectAccount(0);
  }

  wireConnectTelegramFlow();
}

function showGlobalError(message) {
  globalError.textContent = message;
  globalError.style.display = 'block';
}

// ---------------------------------------------------------------------------
// Accounts panel
// ---------------------------------------------------------------------------

function renderAccountList() {
  accountListEl.innerHTML = '';

  if (accounts.length === 0) {
    const li = document.createElement('li');
    li.style.cssText = 'padding:4px 2px 12px; font-size:.85rem; color:var(--text-faint);';
    li.textContent = 'No accounts connected yet.';
    accountListEl.appendChild(li);
    return;
  }

  accounts.forEach((account, index) => {
    const li = document.createElement('li');
    const item = document.createElement('div');
    item.className = `account-item${index === activeAccountIndex ? ' active' : ''}`;
    item.innerHTML = `
      <span class="dot"></span>
      <span class="info">
        <span class="name">Telegram</span>
        <span class="label">${escapeHtml(account.label)}</span>
      </span>
    `;
    item.addEventListener('click', () => selectAccount(index));
    li.appendChild(item);
    accountListEl.appendChild(li);
  });
}

async function selectAccount(index) {
  activeAccountIndex = index;
  activeDialogId = null;
  renderAccountList();
  resetMessagePane();

  const tgConfig = getTelegramConfig();
  const account = accounts[index];

  inboxEmpty.style.display = 'none';
  inboxSplit.style.display = 'flex';
  inboxLoading.style.display = 'inline-block';

  try {
    if (!tgConfig.configured) {
      throw new Error("Telegram login isn't configured yet — the site owner needs to add API credentials.");
    }
    if (!account.client) {
      account.client = await connectWithSession(tgConfig.apiId, tgConfig.apiHash, account.sessionString);
    }
    if (!account.dialogs) {
      account.dialogs = await fetchDialogs(account.client, 30);
    }
    renderDialogList(account.dialogs);
  } catch (err) {
    dialogListEl.innerHTML = `<li class="empty-state"><p>Could not load chats: ${escapeHtml(err.message)}</p></li>`;
  } finally {
    inboxLoading.style.display = 'none';
  }
}

// ---------------------------------------------------------------------------
// Dialog list + messages (the unified inbox two-pane view)
// ---------------------------------------------------------------------------

function renderDialogList(dialogs) {
  dialogListEl.innerHTML = '';

  if (!dialogs || dialogs.length === 0) {
    dialogListEl.innerHTML = '<li class="empty-state"><p>No chats found.</p></li>';
    return;
  }

  dialogs.forEach((dialog) => {
    const li = document.createElement('li');
    const item = document.createElement('div');
    item.className = `dialog-item${dialog.id === activeDialogId ? ' active' : ''}`;
    const initials = (dialog.name || '?').trim().slice(0, 2).toUpperCase();
    item.innerHTML = `
      <span class="avatar">${escapeHtml(initials)}</span>
      <span class="meta">
        <span class="name-row">
          <span class="name">${escapeHtml(dialog.name)}</span>
          <span class="time">${dialog.lastMessageDate ? formatShortTime(dialog.lastMessageDate) : ''}</span>
        </span>
        <span class="preview">${escapeHtml(dialog.lastMessage || '')}</span>
      </span>
      ${dialog.unreadCount > 0 ? `<span class="unread-pill">${dialog.unreadCount}</span>` : ''}
    `;
    item.addEventListener('click', () => selectDialog(dialog));
    li.appendChild(item);
    dialogListEl.appendChild(li);
  });
}

async function selectDialog(dialog) {
  activeDialogId = dialog.id;
  const account = accounts[activeAccountIndex];
  renderDialogList(account.dialogs);

  messageHeadTitle.textContent = dialog.name;
  messagePane.innerHTML = '<div class="empty-state"><span class="spinner"></span></div>';

  try {
    const messages = await fetchMessages(account.client, dialog.id, 50);
    renderMessages(messages);
  } catch (err) {
    messagePane.innerHTML = `<div class="empty-state"><p>Could not load messages: ${escapeHtml(err.message)}</p></div>`;
  }
}

function renderMessages(messages) {
  messagePane.innerHTML = '';

  if (!messages || messages.length === 0) {
    messagePane.innerHTML = '<div class="empty-state"><p>No messages yet.</p></div>';
    return;
  }

  // GramJS returns newest-first; flip to chronological order for display.
  const ordered = [...messages].reverse();

  for (const msg of ordered) {
    const bubble = document.createElement('div');
    bubble.className = `msg-bubble ${msg.outgoing ? 'out' : 'in'}`;

    if (!msg.outgoing) {
      const senderEl = document.createElement('div');
      senderEl.className = 'sender';
      senderEl.textContent = msg.senderName;
      bubble.appendChild(senderEl);
    }

    const textEl = document.createElement('div');
    textEl.textContent = msg.text || '(non-text message)';
    bubble.appendChild(textEl);

    const timeEl = document.createElement('div');
    timeEl.className = 'time';
    timeEl.textContent = msg.date ? new Date(msg.date).toLocaleString() : '';
    bubble.appendChild(timeEl);

    messagePane.appendChild(bubble);
  }

  messagePane.scrollTop = messagePane.scrollHeight;
}

function resetMessagePane() {
  messageHeadTitle.textContent = 'Select a chat';
  messagePane.innerHTML = '<div class="empty-state"><p>Pick a chat on the left to view messages.</p></div>';
}

// ---------------------------------------------------------------------------
// Connect Telegram flow: phone -> OTP code -> (optional) 2FA password.
// Every step happens client-side via GramJS (lib/telegram.js). Once
// connected, the resulting session string is encrypted with the vault key
// BEFORE the POST to /api/vault — the server only ever sees ciphertext.
// ---------------------------------------------------------------------------

function wireConnectTelegramFlow() {
  connectTelegramBtn.addEventListener('click', () => {
    const tgConfig = getTelegramConfig();
    if (!tgConfig.configured) {
      tgNotConfiguredNotice.style.display = 'block';
      return;
    }
    openConnectModal();
  });

  phoneStep.addEventListener('submit', handlePhoneSubmit);
  codeStep.addEventListener('submit', handleCodeSubmit);
  passwordStep.addEventListener('submit', handlePasswordSubmit);

  phoneCancelBtn.addEventListener('click', closeConnectModal);
  codeCancelBtn.addEventListener('click', cancelConnectFlow);
  passwordCancelBtn.addEventListener('click', cancelConnectFlow);
}

async function handlePhoneSubmit(event) {
  event.preventDefault();
  hideModalError();

  const phoneNumber = phoneInput.value.trim();
  if (!phoneNumber) return;

  showModalStep('connecting');
  const tgConfig = getTelegramConfig();

  try {
    const { client, sessionString } = await startLogin({
      apiId: tgConfig.apiId,
      apiHash: tgConfig.apiHash,
      phoneNumber,
      onCodeRequested: () =>
        new Promise((resolve, reject) => {
          pending.codeResolve = resolve;
          pending.codeReject = reject;
          codeInput.value = '';
          showModalStep('code');
        }),
      onPasswordRequested: () =>
        new Promise((resolve, reject) => {
          pending.passwordResolve = resolve;
          pending.passwordReject = reject;
          tgPasswordInput.value = '';
          showModalStep('password');
        }),
      onError: (err) => {
        showModalError(err.message || 'Telegram reported an error. Please try again.');
      },
    });

    showModalStep('connecting');

    // Encrypt client-side, before anything is sent to our server.
    const vaultKey = getVaultKey();
    const { ciphertext, iv } = await encrypt(vaultKey, sessionString);
    const salt = await deriveSaltFromEmail(getUser().email);
    const label = maskPhoneNumber(phoneNumber);

    const created = await createVaultItem({ platform: 'telegram', label, ciphertext, iv, salt });

    accounts.push({
      vaultId: created.id,
      label,
      sessionString,
      client,
      dialogs: null,
    });

    closeConnectModal();
    renderAccountList();
    await selectAccount(accounts.length - 1);
  } catch (err) {
    if (err && err.message === 'Cancelled by user') {
      closeConnectModal();
      return;
    }
    showModalError(err.message || 'Could not connect to Telegram. Please try again.');
    showModalStep('phone');
  }
}

function handleCodeSubmit(event) {
  event.preventDefault();
  const code = codeInput.value.trim();
  if (!code || !pending.codeResolve) return;
  showModalStep('connecting');
  pending.codeResolve(code);
  pending.codeResolve = null;
  pending.codeReject = null;
}

function handlePasswordSubmit(event) {
  event.preventDefault();
  const password = tgPasswordInput.value;
  if (!password || !pending.passwordResolve) return;
  showModalStep('connecting');
  pending.passwordResolve(password);
  pending.passwordResolve = null;
  pending.passwordReject = null;
}

function cancelConnectFlow() {
  const cancelError = new Error('Cancelled by user');
  if (pending.codeReject) pending.codeReject(cancelError);
  if (pending.passwordReject) pending.passwordReject(cancelError);
  pending.codeResolve = pending.codeReject = pending.passwordResolve = pending.passwordReject = null;
  closeConnectModal();
}

function openConnectModal() {
  hideModalError();
  phoneInput.value = '';
  showModalStep('phone');
  connectModalBackdrop.style.display = 'flex';
}

function closeConnectModal() {
  connectModalBackdrop.style.display = 'none';
}

function showModalStep(step) {
  phoneStep.style.display = step === 'phone' ? 'block' : 'none';
  codeStep.style.display = step === 'code' ? 'block' : 'none';
  passwordStep.style.display = step === 'password' ? 'block' : 'none';
  connectingStep.style.display = step === 'connecting' ? 'block' : 'none';
}

function showModalError(message) {
  connectModalError.textContent = message;
  connectModalError.style.display = 'block';
}
function hideModalError() {
  connectModalError.style.display = 'none';
}

// ---------------------------------------------------------------------------
// Ad slot — free tier only, gated on GET /api/auth/me's is_pro flag.
// ---------------------------------------------------------------------------

function renderAdSlot(isPro) {
  adSlotContainer.innerHTML = '';
  if (isPro) return;

  const wrap = document.createElement('div');
  wrap.className = 'ad-slot';
  wrap.innerHTML = `
    <div class="ad-label">Advertisement</div>
    <div class="ad-slot-box">
      <ins class="adsbygoogle"
           style="display:block"
           data-ad-client="ca-pub-3056427584192481"
           data-ad-slot="0000000000"
           data-ad-format="auto"
           data-full-width-responsive="true"></ins>
    </div>
  `;
  adSlotContainer.appendChild(wrap);

  try {
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  } catch (err) {
    console.error('AdSense push failed:', err);
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/**
 * Masks a phone number for display, e.g. "+15551234589" -> "+1 ••• •• 89".
 * @param {string} phone
 */
function maskPhoneNumber(phone) {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.length <= 5) return digits;
  const start = digits.slice(0, 2);
  const end = digits.slice(-2);
  return `${start} ••• •• ${end}`;
}

function formatShortTime(isoDate) {
  const date = new Date(isoDate);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  return isToday
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}
