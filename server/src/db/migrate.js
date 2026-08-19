// Idempotent migration runner: safe to run on every deploy.
// Uses CREATE TABLE/INDEX/EXTENSION IF NOT EXISTS throughout schema.sql,
// so re-running against an already-migrated database is a no-op.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./pool');

async function migrate() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');

  console.log('Running database migration...');
  try {
    await pool.query(schema);
    console.log('Migration complete.');
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

migrate();
