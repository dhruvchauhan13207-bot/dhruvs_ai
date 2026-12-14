const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const requireAuth = require('../middleware/auth');
const {
  EmailNotConfiguredError,
  isEmailConfigured,
  sendResetEmail
} = require('../utils/mailer');
const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function makeToken(user) {
  return jwt.sign({ userId: user._id.toString() }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

router.post('/register', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2 || name.length > 60) return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
    const hash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, password: hash });
    res.status(201).json({ token: makeToken(user), user: { id: user._id, name: user.name, email: user.email } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'This email is already registered.' });
    console.error('Register error:', error.message);
    res.status(500).json({ error: 'Could not create your account. Please try again.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = await User.findOne({ email }).select('+password');
    if (!user || !(await bcrypt.compare(password, user.password))) return res.status(401).json({ error: 'Incorrect email or password.' });
    res.json({ token: makeToken(user), user: { id: user._id, name: user.name, email: user.email } });
  } catch (error) {
    console.error('Login error:', error.message);
    res.status(500).json({ error: 'Could not log in. Please try again.' });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    if (!isEmailConfigured()) {
      return res.status(503).json({
        error: 'Password reset email is not configured yet. Add GMAIL_USER and GMAIL_APP_PASSWORD (or BREVO_API_KEY and MAIL_FROM) in .env / Render.'
      });
    }

    const user = await User.findOne({ email }).select('+resetCodeHash +resetCodeExpiresAt +resetCodeAttempts');
    if (user) {
      const code = crypto.randomInt(100000, 1000000).toString();
      user.resetCodeHash = await bcrypt.hash(code, 10);
      user.resetCodeExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
      user.resetCodeAttempts = 0;
      await user.save();

      try {
        await sendResetEmail({ to: user.email, name: user.name, code });
      } catch (mailError) {
        user.resetCodeHash = undefined;
        user.resetCodeExpiresAt = undefined;
        user.resetCodeAttempts = 0;
        await user.save().catch(() => {});
        throw mailError;
      }
    }

    res.json({
      success: true,
      message: 'If an account exists for this email, a 6-digit reset code has been sent.'
    });
  } catch (error) {
    if (error instanceof EmailNotConfiguredError) {
      return res.status(503).json({ error: error.message });
    }
    console.error('Forgot password error:', error.message);
    res.status(502).json({ error: 'Could not send reset email right now. Please try again.' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the 6-digit reset code sent to your email.' });
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }

    const user = await User.findOne({ email }).select('+resetCodeHash +resetCodeExpiresAt +resetCodeAttempts');

    if (
      !user ||
      !user.resetCodeHash ||
      !user.resetCodeExpiresAt ||
      user.resetCodeExpiresAt.getTime() <= Date.now() ||
      (user.resetCodeAttempts || 0) >= 5
    ) {
      return res.status(400).json({ error: 'Invalid or expired reset code. Please request a new one.' });
    }

    const matches = await bcrypt.compare(code, user.resetCodeHash);
    if (!matches) {
      user.resetCodeAttempts = (user.resetCodeAttempts || 0) + 1;
      if (user.resetCodeAttempts >= 5) {
        user.resetCodeHash = undefined;
        user.resetCodeExpiresAt = undefined;
      }
      await user.save();
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    user.password = await bcrypt.hash(newPassword, 12);
    user.resetCodeHash = undefined;
    user.resetCodeExpiresAt = undefined;
    user.resetCodeAttempts = 0;
    await user.save();

    res.json({
      success: true,
      message: 'Password updated successfully. You can now log in.'
    });
  } catch (error) {
    console.error('Reset password error:', error.message);
    res.status(500).json({ error: 'Could not reset password. Please try again.' });
  }
});

router.get('/me', requireAuth, (req, res) => res.json({ user: { id: req.user._id, name: req.user.name, email: req.user.email } }));
module.exports = router;
