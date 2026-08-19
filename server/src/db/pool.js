const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  // Fail fast and loud rather than letting every query error out mysteriously later.
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

// Neon (and most managed Postgres hosts) require TLS. rejectUnauthorized: false
// avoids needing the host's CA bundle locally; Neon's connection string already
// includes sslmode=require, this just makes the pg driver agree to negotiate TLS.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

module.exports = pool;
