# AlienWeb Social — API Server

Backend for AlienWeb Social. This service is intentionally "dumb": it handles
login for your AlienWeb Social account, and stores/retrieves opaque encrypted
blobs (your connected-account credentials, e.g. Telegram session strings).
Those blobs are encrypted **in your browser** before they're ever sent here —
this server never sees, logs, or is able to decrypt their contents.

This guide assumes you've never used Render or Neon before. It walks through
getting a free Postgres database and deploying this API, end to end.

## What you'll end up with

- A free Postgres database on **Neon**.
- This API running on **Render**, reachable at a URL like
  `https://alienweb-social-api.onrender.com`.

Both have permanent free tiers suitable for getting started.

---

## Step 1 — Create a free Postgres database on Neon

1. Go to https://neon.tech and click **Sign up**. You can sign up with GitHub,
   Google, or email — no credit card required for the free tier.
2. After signing up, Neon prompts you to create a project. Give it any name,
   e.g. `alienweb-social`, and pick a region close to where you'll deploy
   Render (US East / Oregon are good defaults if unsure).
3. Once the project is created, you'll land on the project dashboard. Find
   the **Connection Details** panel (sometimes labeled "Connection string").
4. Make sure the dropdown is set to include the password (Neon sometimes
   hides it behind a "Show password" toggle), then copy the full connection
   string. It looks like:

   ```
   postgresql://neondb_owner:AbCdEf123456@ep-cool-example-123456.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```

5. Save this somewhere safe — this is your `DATABASE_URL`. You'll paste it
   into Render in Step 3. You do **not** need to run any SQL yourself; this
   repo's migration script creates the tables automatically on first deploy.

---

## Step 2 — Push this code to GitHub

Render deploys from a GitHub (or GitLab) repository.

1. Create a new repository on GitHub (public or private both work).
2. Push the contents of this project (the folder containing `server/` and
   `render.yaml`) to that repository.

If you're not sure how, from the project's root folder:

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Step 3 — Deploy to Render using the blueprint

This repo includes a `render.yaml` file at its root, which Render calls a
"Blueprint" — it describes the service so Render can set it up automatically
instead of you clicking through manual configuration screens.

1. Go to https://render.com and click **Get Started** / **Sign Up**. You can
   sign up with GitHub — this also makes connecting your repo easier. No
   credit card required for the free tier.
2. From the Render dashboard, click **New +** → **Blueprint**.
3. Connect your GitHub account if prompted, then select the repository you
   pushed in Step 2.
4. Render will detect `render.yaml` and show you a preview of the service it's
   about to create: a web service named `alienweb-social-api`. Click **Apply**
   (or **Create New Resources**, depending on Render's current wording).
5. Render will ask you to fill in the environment variables marked
   `sync: false` in `render.yaml`, since those are secrets it won't guess for
   you:
   - **DATABASE_URL** — paste the Neon connection string from Step 1.
   - **JWT_SECRET** — a long random string used to sign login sessions. You
     can generate one locally with:
     ```bash
     node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
     ```
     Or just mash your keyboard for 40+ characters — it just needs to be
     long and secret. Save it somewhere; you won't need it again unless you
     redeploy from scratch, but changing it later will log out all users.
6. After creating the service, open it from the Render dashboard and go to
   **Environment**. Confirm (or add) one more variable:
   - **FRONTEND_ORIGIN** — the URL(s) of your deployed frontend, comma
     separated if you have more than one (e.g. a local dev URL and a
     production URL). Example:
     ```
     http://localhost:5173,https://alienweb-social.vercel.app
     ```
     This controls which websites are allowed to call this API from a
     browser. The `render.yaml` file ships with a placeholder value here —
     make sure to replace it with your actual frontend URL(s), or signups
     and logins from your frontend will fail with a CORS error.
7. Render will now build and deploy automatically. The build command
   (`npm install && npm run migrate`) installs dependencies and creates the
   database tables in Neon. This takes a few minutes on the first deploy.

You can watch progress in the **Logs** tab of the service. Look for:

```
Running database migration...
Migration complete.
AlienWeb Social API listening on port 10000
```

---

## Step 4 — Verify it's working

Once the deploy shows "Live" in Render, find your service's URL at the top of
its dashboard page — it looks like `https://alienweb-social-api.onrender.com`.

Check the health endpoint:

```bash
curl https://alienweb-social-api.onrender.com/health
```

You should get back:

```json
{"status":"ok"}
```

If you get that, the API is live and connected to the database. You can also
try creating a test account:

```bash
curl -X POST https://alienweb-social-api.onrender.com/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"a-long-test-password"}'
```

A successful response includes a `token` and a `user` object.

**Note on the free plan:** Render's free web services spin down after 15
minutes of inactivity and take ~30-50 seconds to wake up on the next request.
This is normal — the health check confirms the service is configured
correctly, not that it's always instantly responsive.

---

## Local development

```bash
cd server
cp .env.example .env
# edit .env with your Neon DATABASE_URL and a JWT_SECRET
npm install
npm run migrate   # creates tables, safe to re-run
npm start         # listens on http://localhost:3000
```

---

## API summary

| Method | Path              | Auth required | Notes                              |
|--------|-------------------|----------------|-------------------------------------|
| GET    | `/health`         | No             | Health check for Render             |
| POST   | `/api/auth/signup`| No             | `{ email, password }`               |
| POST   | `/api/auth/login` | No             | `{ email, password }`               |
| GET    | `/api/auth/me`    | Yes            | Returns current user                |
| GET    | `/api/vault`      | Yes            | List your vault items               |
| POST   | `/api/vault`      | Yes            | `{ platform, label, ciphertext, iv, salt }` |
| PUT    | `/api/vault/:id`  | Yes            | `{ ciphertext, iv, salt }`          |
| DELETE | `/api/vault/:id`  | Yes            | 204 on success                      |

Authenticated requests need `Authorization: Bearer <token>` from
signup/login. `ciphertext`, `iv`, and `salt` are opaque strings produced by
your client-side encryption — this server never inspects their contents.
