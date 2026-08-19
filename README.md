# AlienWeb Social

A zero-knowledge social account manager — starting with Telegram. Part of the
[AlienWeb](https://alienweb.in) family of products, hosted separately at
[social.alienweb.in](https://social.alienweb.in).

## What "zero-knowledge" actually means here

Your connected-account credentials (starting with your Telegram session) are
encrypted **in your browser** with a key derived from your AlienWeb Social
password — via PBKDF2, using the Web Crypto API — before anything is sent to
our server. The server only ever stores ciphertext it cannot decrypt: it never
receives the derived key, and the key never leaves your browser's memory. This
isn't a marketing claim, it's how the code is structured — see
[`web/src/lib/crypto.js`](web/src/lib/crypto.js).

Telegram login and all message fetching happen client-side via
[GramJS](https://github.com/gram-js/gramjs), Telegram's real, officially
supported MTProto client library (the same protocol Telegram Desktop and
Telegram Web use) — not a reverse-engineered or unofficial API.

## Structure

```
server/   Node/Express API — auth + encrypted-blob storage. Deliberately
          "dumb": it never sees plaintext credentials. Deploys to Render.
web/      Vite + vanilla JS frontend — all crypto, all Telegram interaction,
          the dashboard UI. Deploys to GitHub Pages via GitHub Actions.
```

Each has its own README with setup details: [server/README.md](server/README.md),
[web/README.md](web/README.md).

## Monetization

Free tier shows a single AdSense ad in the dashboard (gated on the `is_pro`
flag from `/api/auth/me`). Paid tier removes ads and unlocks more connected
accounts. Billing/payment integration is not yet built — `is_pro` is a plain
boolean column for now, flip it manually per user until a real billing flow
is added.

## Deployment checklist

1. **Neon** (Postgres) — create a free project, copy the connection string.
2. **Render** — connect this repo, deploy via `render.yaml` (Blueprint),
   set `DATABASE_URL` and `JWT_SECRET` when prompted. See `server/README.md`.
3. **Telegram API credentials** — get `api_id`/`api_hash` from
   https://my.telegram.org/apps (one-time, free, ~2 minutes, any Telegram
   account — this identifies the *app*, not individual users).
4. **GitHub repo secrets** (Settings → Secrets and variables → Actions):
   `VITE_API_BASE_URL` (your Render URL), `VITE_TG_API_ID`, `VITE_TG_API_HASH`.
5. **GitHub Pages**: repo Settings → Pages → Source: "GitHub Actions".
6. **DNS**: `social.alienweb.in` is already a Cloudflare CNAME to
   `sayedaminul01.github.io`, proxied — matches the pattern used by the rest
   of the AlienWeb subdomains.
7. Once the frontend is live, update `FRONTEND_ORIGIN` in Render's
   environment settings from the placeholder to `https://social.alienweb.in`
   — required for the backend's CORS policy to accept requests from it.
