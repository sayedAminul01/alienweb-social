import './style.css';
import { initThemeToggle } from './lib/theme.js';
import { signup, setVaultKey } from './lib/session.js';
import { deriveSaltFromEmail, deriveVaultKey } from './lib/crypto.js';

initThemeToggle();

const form = document.getElementById('signup-form');
const errorBox = document.getElementById('form-error');
const submitBtn = document.getElementById('submit-btn');

function showError(message) {
  errorBox.textContent = message;
  errorBox.style.display = 'block';
}

function hideError() {
  errorBox.style.display = 'none';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideError();

  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const confirmPassword = document.getElementById('confirm-password').value;

  if (password.length < 8) {
    showError('Password must be at least 8 characters.');
    return;
  }
  if (password !== confirmPassword) {
    showError("Passwords don't match.");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating account…';

  try {
    // 1. Create the account on the server.
    await signup(email, password);

    // 2. Immediately derive the vault key, entirely client-side. The salt
    //    is deterministic from the email (see deriveSaltFromEmail's doc
    //    comment in lib/crypto.js for why that's safe) so any device can
    //    re-derive the same key from just the email + password, with
    //    nothing extra to store or sync. The derived key itself never
    //    leaves this module boundary except into in-memory session state.
    const salt = await deriveSaltFromEmail(email);
    const vaultKey = await deriveVaultKey(password, salt);
    setVaultKey(vaultKey);

    window.location.href = '/dashboard.html';
  } catch (err) {
    showError(err.message || 'Something went wrong. Please try again.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create account';
  }
});
