const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const pool = require('../db/pool');
const { signToken } = require('../lib/jwt');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Blunts credential-stuffing / brute-force attempts against auth endpoints.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

function isNonEmptyString(v) {
  return typeof v === 'string' && v.length > 0;
}

function publicUser(row) {
  return { id: row.id, email: row.email, is_pro: row.is_pro };
}

router.post('/signup', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (!isNonEmptyString(email) || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }
    if (!isNonEmptyString(password) || password.length < MIN_PASSWORD_LENGTH) {
      return res
        .status(400)
        .json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    let result;
    try {
      result = await pool.query(
        `INSERT INTO users (email, password_hash)
         VALUES ($1, $2)
         RETURNING id, email, is_pro`,
        [normalizedEmail, passwordHash]
      );
    } catch (err) {
      if (err.code === '23505') {
        // unique_violation on users.email
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
      throw err;
    }

    const user = result.rows[0];
    const token = signToken(user.id);
    return res.status(201).json({ token, user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (!isNonEmptyString(email) || !isNonEmptyString(password)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const result = await pool.query(
      `SELECT id, email, password_hash, is_pro FROM users WHERE email = $1`,
      [normalizedEmail]
    );

    const user = result.rows[0];
    // Compare against a dummy hash when the user doesn't exist, so response
    // timing doesn't reveal whether the email is registered.
    const hashToCheck = user ? user.password_hash : '$2a$12$invalidsaltinvalidsaltinvalidsaltinvalidsal';
    const passwordMatches = await bcrypt.compare(password, hashToCheck);

    if (!user || !passwordMatches) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = signToken(user.id);
    return res.json({ token, user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, email, is_pro FROM users WHERE id = $1`,
      [req.userId]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }
    return res.json(publicUser(user));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
