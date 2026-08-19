const express = require('express');
const pool = require('../db/pool');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
router.use(requireAuth);

function isNonEmptyString(v) {
  return typeof v === 'string' && v.length > 0;
}

// NOTE: ciphertext/iv/salt are opaque, client-encrypted strings. This server
// only checks that they are present and non-empty — it must never attempt to
// parse, decode, decrypt, or interpret their contents in any way.

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, platform, label, ciphertext, iv, salt, created_at, updated_at
       FROM vault_items
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [req.userId]
    );
    return res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { platform, label, ciphertext, iv, salt } = req.body || {};

    if (!isNonEmptyString(platform) || !isNonEmptyString(ciphertext) ||
        !isNonEmptyString(iv) || !isNonEmptyString(salt)) {
      return res
        .status(400)
        .json({ error: 'platform, ciphertext, iv, and salt are required non-empty strings' });
    }
    if (label !== undefined && label !== null && typeof label !== 'string') {
      return res.status(400).json({ error: 'label must be a string' });
    }

    const result = await pool.query(
      `INSERT INTO vault_items (user_id, platform, label, ciphertext, iv, salt)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, platform, label, ciphertext, iv, salt, created_at, updated_at`,
      [req.userId, platform, label ?? null, ciphertext, iv, salt]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { ciphertext, iv, salt } = req.body || {};

    if (!isNonEmptyString(ciphertext) || !isNonEmptyString(iv) || !isNonEmptyString(salt)) {
      return res
        .status(400)
        .json({ error: 'ciphertext, iv, and salt are required non-empty strings' });
    }

    const result = await pool.query(
      `UPDATE vault_items
       SET ciphertext = $1, iv = $2, salt = $3, updated_at = now()
       WHERE id = $4 AND user_id = $5
       RETURNING id, platform, label, ciphertext, iv, salt, created_at, updated_at`,
      [ciphertext, iv, salt, req.params.id, req.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Vault item not found' });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    if (err.code === '22P02') {
      // invalid_text_representation: :id wasn't a valid uuid — treat as not found.
      return res.status(404).json({ error: 'Vault item not found' });
    }
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query(
      `DELETE FROM vault_items WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.id, req.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Vault item not found' });
    }

    return res.status(204).send();
  } catch (err) {
    if (err.code === '22P02') {
      return res.status(404).json({ error: 'Vault item not found' });
    }
    next(err);
  }
});

module.exports = router;
