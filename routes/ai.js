const express = require('express');
const mongoose = require('mongoose');
const Chat = require('../models/Chat');
const requireAuth = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const BASE_SYSTEM_INSTRUCTION =
  'You are Dhruvs_AI, a friendly, accurate and helpful AI assistant. Explain technical topics clearly and use simple language when appropriate.';

const MODE_INSTRUCTIONS = {
  default: '',
  coding:
    'Act as a patient programming tutor. Explain code step by step, use beginner-friendly examples, and show complete working code when useful.',
  learning:
    'Act as a patient tutor. Explain concepts in simple language with clear steps and examples.',
  writing:
    'Act as a professional writing assistant. Help create clear, polished writing.'
};

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
]);

// Ordered fallback models so transient demand/deprecation on one model does not break chat
const FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash'
];

function getCandidateModels() {
  const configured = String(process.env.GEMINI_MODEL || '').trim();
  const list = configured ? [configured, ...FALLBACK_MODELS] : [...FALLBACK_MODELS];
  return [...new Set(list)];
}

function getErrorStatus(error) {
  if (typeof error?.status === 'number') return error.status;
  if (typeof error?.code === 'number') return error.code;
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 504;
  const match = String(error?.message || '').match(/"code"\s*:\s*(\d{3})/);
  return match ? Number(match[1]) : 0;
}

function isRetryableModelError(error, status) {
  if (status === 404 || status === 408 || status === 500 || status === 503 || status === 504) {
    return true;
  }
  const msg = String(error?.message || '').toLowerCase();
  return (
    msg.includes('deadline') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('not found')
  );
}

function extractReplyText(response) {
  if (!response) return '';
  try {
    const direct = String(response.text || '').trim();
    if (direct) return direct;
  } catch {
    // Fallback to manual candidate inspection if getter throws
  }

  const parts = response.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';

  return parts
    .filter(part => typeof part?.text === 'string' && !part.thought)
    .map(part => part.text)
    .join('')
    .trim();
}

function parseUploadedImage(rawImage) {
  if (!rawImage || typeof rawImage !== 'object') return null;

  let mimeType = String(rawImage.mimeType || '').trim().toLowerCase();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  let data = String(rawImage.data || '').trim();

  if (data.startsWith('data:')) {
    const match = data.match(/^data:([^;]+);base64,(.+)$/i);
    if (!match) {
      return { error: 'Invalid uploaded image format.' };
    }
    let detectedMime = match[1].toLowerCase();
    if (detectedMime === 'image/jpg') detectedMime = 'image/jpeg';
    mimeType = mimeType || detectedMime;
    data = match[2];
  }

  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    return {
      error: 'Unsupported image type. Please upload a PNG, JPEG, WEBP, or GIF image.'
    };
  }

  const cleanData = data.replace(/\s+/g, '');
  if (!cleanData || !/^[A-Za-z0-9+/=]+$/.test(cleanData)) {
    return { error: 'Uploaded image data is invalid.' };
  }

  // ~5 MB raw binary image limit
  if (cleanData.length > 7 * 1024 * 1024) {
    return {
      error: 'Uploaded image is too large. Please keep it under 5 MB.'
    };
  }

  return { mimeType, data: cleanData };
}

router.post('/', async (req, res) => {
  try {
    const rawMessage = String(req.body.message || '').trim();
    const chatId = req.body.chatId ? String(req.body.chatId).trim() : null;
    const mode = String(req.body.mode || 'default').trim();
    const parsedImage = parseUploadedImage(req.body.image);

    if (parsedImage?.error) {
      return res.status(400).json({ error: parsedImage.error });
    }

    if (!rawMessage && !parsedImage) {
      return res.status(400).json({
        error: 'Please type a message or attach an image first.'
      });
    }

    if (rawMessage.length > 12000) {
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
      if (!mongoose.Types.ObjectId.isValid(chatId)) {
        return res.status(404).json({
          error: 'Conversation not found. Start a new chat.'
        });
      }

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
      const initialTitle = rawMessage
        ? rawMessage.slice(0, 55)
        : 'Image analysis';
      chat = new Chat({
        user: req.user._id,
        title: initialTitle || 'New conversation',
        messages: []
      });
    }

    const recentMessages = chat.messages.slice(-20);
    const history = recentMessages.map((m, idx) => {
      const parts = [{ text: m.text || ' ' }];
      // Preserve the most recent image from the last couple of turns for follow-up questions
      if (idx >= recentMessages.length - 4 && m.imageUrl && m.imageUrl.startsWith('data:')) {
        const histImage = parseUploadedImage({ data: m.imageUrl });
        if (histImage && !histImage.error) {
          parts.push({
            inlineData: {
              mimeType: histImage.mimeType,
              data: histImage.data
            }
          });
        }
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts
      };
    });

    const promptText = rawMessage || 'Please describe and analyze this image.';
    const userParts = [{ text: promptText }];
    if (parsedImage) {
      userParts.push({
        inlineData: {
          mimeType: parsedImage.mimeType,
          data: parsedImage.data
        }
      });
    }

    history.push({
      role: 'user',
      parts: userParts
    });

    const modeExtra = MODE_INSTRUCTIONS[mode] || '';
    const systemInstruction = modeExtra
      ? `${BASE_SYSTEM_INSTRUCTION}\n\n${modeExtra}`
      : BASE_SYSTEM_INSTRUCTION;

    const { GoogleGenAI } = await import('@google/genai');

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { timeout: 30000 }
    });

    const candidates = getCandidateModels();
    let reply = '';
    let lastError = null;

    for (const model of candidates) {
      try {
        const candidateResponse = await ai.models.generateContent({
          model,
          contents: history,
          config: { systemInstruction }
        });
        const text = extractReplyText(candidateResponse);
        if (text) {
          reply = text;
          break;
        }
      } catch (err) {
        lastError = err;
        const errStatus = getErrorStatus(err);
        console.warn(`Gemini model ${model} failed (${errStatus || 'ERR'}):`, err.message);
        if (!isRetryableModelError(err, errStatus)) {
          throw err;
        }
      }
    }

    if (!reply) {
      throw lastError || new Error('The AI returned an empty response.');
    }

    const savedUserText = rawMessage || '[Image uploaded]';
    const storedImageUrl =
      parsedImage && parsedImage.data.length <= 1800000
        ? `data:${parsedImage.mimeType};base64,${parsedImage.data}`
        : undefined;

    chat.messages.push(
      {
        role: 'user',
        text: savedUserText,
        ...(storedImageUrl ? { imageUrl: storedImageUrl } : {})
      },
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
    const errStatus = getErrorStatus(error);
    console.error('Gemini AI chat error:', errStatus, error.message);

    if (errStatus === 429) {
      return res.status(429).json({
        error: 'Gemini usage limit reached. Please try again later.'
      });
    }

    if (errStatus === 400 || errStatus === 401 || errStatus === 403) {
      return res.status(502).json({
        error: 'Gemini API key or request is invalid. Check your Gemini settings.'
      });
    }

    if (errStatus === 503 || errStatus === 504) {
      return res.status(503).json({
        error: 'Gemini AI is temporarily busy or timed out. Please try again.'
      });
    }

    res.status(502).json({
      error: 'Dhruvs_AI could not get a response right now. Please try again.'
    });
  }
});

module.exports = router;
