const express = require('express');
const mongoose = require('mongoose');
const Chat = require('../models/Chat');
const requireAuth = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const chats = await Chat.find({ user: req.user._id }).sort({ updatedAt: -1 }).select('title updatedAt messages');
  res.json({ chats: chats.map(c => ({ id: c._id, title: c.title, updatedAt: c.updatedAt, messageCount: c.messages.length })) });
});

router.get('/:id', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  const chat = await Chat.findOne({ _id: req.params.id, user: req.user._id });
  if (!chat) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ chat: { id: chat._id, title: chat.title, messages: chat.messages, updatedAt: chat.updatedAt } });
});

router.delete('/:id', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  const deleted = await Chat.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!deleted) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ success: true });
});

router.delete('/', async (req, res) => {
  await Chat.deleteMany({ user: req.user._id });
  res.json({ success: true });
});
module.exports = router;
