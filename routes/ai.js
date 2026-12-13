
const express = require('express');
const Chat = require('../models/Chat');
const requireAuth = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.post('/', async (req, res) => {
  try {
    const message = String(req.body.message || '').trim();
    const chatId = req.body.chatId || null;

    if (!message) {
      return res.status(400).json({ error: 'Please type a message first.' });
    }

    if (message.length > 12000) {
      return res.status(400).json({
        error: 'Message is too long. Keep it under 12,000 characters.'
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'Gemini API is not configured. Add GEMINI_API_KEY to .env.'
      });
    }

    let chat;

    if (chatId) {
      chat = await Chat.findOne({
        _id: chatId,
        user: req.user._id
      });

      if (!chat) {
        return res.status(404).json({
          error: 'Conversation not found. Start a new chat.'
        });
      }
    } else {
      chat = new Chat({
        user: req.user._id,
        title: message.slice(0, 55) || 'New conversation',
        messages: []
      });
    }

    const history = chat.messages.slice(-20).map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }]
    }));

    history.push({
      role: 'user',
      parts: [{ text: message }]
    });

    const { GoogleGenAI } = await import('@google/genai');

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY
    });

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      contents: history,
      config: {
        systemInstruction:
          'You are Dhruvs_AI, a friendly, accurate and helpful AI assistant. Explain technical topics clearly and use simple language when appropriate.'
      }
    });

    const reply = (response.text || '').trim();

    if (!reply) {
      throw new Error('The AI returned an empty response.');
    }

    chat.messages.push(
      { role: 'user', text: message },
      { role: 'assistant', text: reply }
    );

    await chat.save();

    res.json({
      chatId: chat._id,
      title: chat.title,
      reply,
      messages: chat.messages
    });

  } catch (error) {
    console.error('Gemini AI chat error:', error.message);

    const status = error.status === 429 ? 429 : 502;

    res.status(status).json({
      error:
        error.status === 429
          ? 'Gemini usage limit reached. Please try again later.'
          : error.status === 400 || error.status === 401 || error.status === 403
          ? 'Gemini API key or request is invalid. Check your Gemini settings.'
          : 'Dhruvs_AI could not get a response right now. Please try again.'
    });
  }
});

module.exports = router;
