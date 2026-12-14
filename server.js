
require('dotenv').config();
require('express-async-errors');

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

// Check JWT Secret
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET is missing or too short. Add a random secret of at least 32 characters to .env.');
  process.exit(1);
}

// Security
app.use(helmet({ contentSecurityPolicy: false }));

// Rate limits
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/chat', rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.use('/api/images', rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

// Allow image payloads on /api/chat while keeping strict 30kb JSON limit elsewhere
app.use('/api/chat', express.json({ limit: '8mb' }), require('./routes/ai'));

// Request limits for all other routes
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/chats', require('./routes/chats'));
app.use('/api/images', require('./routes/images'));

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    app: 'Dhruvs_AI'
  });
});

// Frontend
app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error Handler
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      error: 'Uploaded image or message is too large. Please use an image under 5 MB.'
    });
  }

  console.error('Server error:', err.message);
  res.status(500).json({
    error: 'Something went wrong on the server.'
  });
});

// Start Server
async function start() {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is missing. Add your MongoDB connection string to .env.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000
  });

  console.log('MongoDB connected successfully.');

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dhruvs_AI is running at http://localhost:${PORT}`);
  });
}

start().catch(error => {
  console.error('Could not start Dhruvs_AI:', error.message);
  process.exit(1);
});
