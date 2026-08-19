# AlienWeb Social — web

The frontend for AlienWeb Social, a zero-knowledge social account manager
starting with Telegram. Vite + vanilla JS, no framework — matching the plain
HTML/CSS/JS philosophy of [alienweb.in](https://alienweb.in), with Vite only
because it's needed to bundle [GramJS](https://www.npmjs.com/package/telegram)
(the `telegram` npm package) for the browser.

## The zero-knowledge architecture, briefly

1. You connect a Telegram account by logging in with your phone number and
   the OTP Telegram sends you (and your 2FA password, if you have one). This
   entire handshake happens **in your browser**, using GramJS — Telegram's
   real, officially-sanctioned MTProto client protocol (the same one
   Telegram Desktop and Telegram Web use). It is not a scraped or
   reverse-engineered integration.
2. That login produces a **session string** — the credential that lets us
   reconnect to your Telegram account later without you re-entering the OTP
   every time.
3. Before that session string ever leaves your device, it's encrypted with
   AES-GCM using a key derived (via PBKDF2, 250,000+ iterations) from your
   AlienWeb Social account **password**. This derivation happens with the
   browser's native Web Crypto API — see `src/lib/crypto.js`.
4. Only the resulting ciphertext is sent to our server (`POST /api/vault`).
   The encryption key itself is never transmitted, never stored server-side,
   and only ever lives in an in-memory JavaScript variable in your tab (see
   `src/lib/session.js`) — never in `localStorage`, `sessionStorage`, or a
   cookie.

The consequence, stated plainly in the product itself: **if you forget your
password, we cannot recover your connected accounts.** We never have a copy
of the key that protects them. That's not a caveat — it's the point.

Because the vault key only lives in memory, refreshing the page "locks" the
vault (same idea as Bitwarden's lock/unlock). The dashboard detects this and
prompts you to re-enter your password to re-derive the key — no data is
re-sent to the server for this, it's a local recomputation.

## Project layout

```
web/
  index.html          marketing/landing page
  signup.html          + src/signup.js
  login.html            + src/login.js
  dashboard.html        + src/dashboard.js   (the main app)
  src/
    style.css          design system (adapted from alienweb.in's tokens)
    lib/
      crypto.js         PBKDF2 key derivation + AES-GCM encrypt/decrypt (Web Crypto API)
      session.js        auth token + in-memory-only vault key state
      api.js             thin fetch wrapper for the backend API
      telegram.js        GramJS wrapper: login handshake, dialogs, messages
      theme.js           light/dark mode toggle
  public/
    CNAME               social.alienweb.in (copied into dist/ by Vite)
```

## Running locally

```bash
npm install
cp .env.example .env   # then fill in the values below
npm run dev
```

This starts Vite's dev server (default `http://localhost:5173`) with hot
reload across all four HTML entry points (`index.html`, `signup.html`,
`login.html`, `dashboard.html`).

`npm run build` produces a static `dist/` folder (this is a real
multi-page Vite build — verified locally); `npm run preview` serves it.

## Environment variables

All are Vite env vars (`VITE_*` prefix required for client exposure), read
via `import.meta.env` and configured either in `.env` locally or as GitHub
Actions repository secrets for the Pages deploy (see below).

| Variable | Required | What it is |
|---|---|---|
| `VITE_API_BASE_URL` | No — falls back to `http://localhost:3000` | Base URL of the backend API. Point this at the deployed Render URL for production. |
| `VITE_TG_API_ID` | Yes, for Telegram login to work | Telegram app credential. |
| `VITE_TG_API_HASH` | Yes, for Telegram login to work | Telegram app credential. |

**Getting `VITE_TG_API_ID` / `VITE_TG_API_HASH`:** go to
[my.telegram.org/apps](https://my.telegram.org/apps), log in with the *site
operator's own* Telegram account (any account works — this is a one-time,
free, ~2-minute step), and create an app. These two values identify the
*application*, not any individual end user — every AlienWeb Social user logs
in with their own phone number, but all of them share these app credentials.
It's safe for these to end up in the public frontend bundle; that's how every
third-party Telegram client works.

Until these are set, the dashboard's "Connect Telegram" button shows a clear
in-app message rather than failing silently or crashing.

## Deploying (GitHub Pages)

`.github/workflows/deploy.yml` (at the repo root) builds this `web/`
project and deploys `web/dist` to GitHub Pages on every push to `main` that
touches `web/**`. It uses the standard `actions/configure-pages` +
`actions/upload-pages-artifact` + `actions/deploy-pages` flow.

Because Vite env vars are baked in at **build time**, not runtime, the
workflow injects them from **GitHub Actions repository secrets**:

- `VITE_API_BASE_URL`
- `VITE_TG_API_ID`
- `VITE_TG_API_HASH`

Add these under the repo's Settings → Secrets and variables → Actions before
the first deploy, or the build will run with the dev fallback API URL and
Telegram login disabled.

`public/CNAME` (containing `social.alienweb.in`) is copied into `dist/` by
Vite automatically, so the custom domain survives every deploy. You still
need to point the domain's DNS at GitHub Pages and set it once in the repo's
Pages settings — see GitHub's docs on custom domains for the exact CNAME/A
records.
