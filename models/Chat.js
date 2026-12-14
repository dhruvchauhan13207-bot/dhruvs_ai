const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  role: { type: String, enum: ['user', 'assistant'], required: true },
  text: { type: String, required: true, maxlength: 30000 },
  imageUrl: { type: String },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const chatSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, default: 'New conversation', maxlength: 80 },
  messages: { type: [messageSchema], default: [] }
}, { timestamps: true });

chatSchema.index({ user: 1, updatedAt: -1 });
module.exports = mongoose.model('Chat', chatSchema);
