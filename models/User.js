const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  resetCodeHash: { type: String, select: false },
  resetCodeExpiresAt: { type: Date, select: false },
  resetCodeAttempts: { type: Number, default: 0, select: false }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
