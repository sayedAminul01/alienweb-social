import './style.css';
import { initThemeToggle } from './lib/theme.js';
import { login, setVaultKey } from './lib/session.js';
import { deriveSaltFromEmail, deriveVaultKey } from './lib/crypto.js';

initThemeToggle();

const form = document.getElementById('login-form');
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

  submitBtn.disabled = true;
  submitBtn.textContent = 'Logging in…';

  try {
    await login(email, password);

    // Re-derive the vault key the same deterministic way as signup: same
    // email -> same salt -> same key, given the same password. No extra
    // round trip, no secret to fetch.
    const salt = await deriveSaltFromEmail(email);
    const vaultKey = await deriveVaultKey(password, salt);
    setVaultKey(vaultKey);

    window.location.href = '/dashboard.html';
  } catch (err) {
    showError(err.message || 'Something went wrong. Please try again.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Log in';
  }
});
