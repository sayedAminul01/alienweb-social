require('dotenv').config();
const express = require('express');
const cors = require('cors');

const authRouter = require('./routes/auth');
const vaultRouter = require('./routes/vault');

const app = express();

// FRONTEND_ORIGIN may be a comma-separated list (e.g. local dev + prod).
const allowedOrigins = (process.env.FRONTEND_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests (no Origin header, e.g. curl/health checks)
      // and any origin present in the allowlist.
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);

// Vault ciphertext blobs are small (a Telegram session string is a few hundred
// bytes even encrypted) — 256kb is generous headroom, not a hint about payload shape.
app.use(express.json({ limit: '256kb' }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/vault', vaultRouter);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error-handling middleware: log full detail server-side, never leak stack
// traces or internals to the client.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`AlienWeb Social API listening on port ${PORT}`);
});
