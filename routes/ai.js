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

// Models known to hang/deadline-exceed on standard keys; deprioritized if configured in env
const SLOW_OR_BROKEN_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite'
]);

const MODEL_COOLDOWN_MS = 10 * 60 * 1000;
const failedModelUntil = new Map();
let lastWorkingModel = null;
let cachedAiClient = null;
let cachedAiKey = null;

async function getGenAIClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    const { GoogleGenAI } = await import('@google/genai');
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { timeout: 25000 }
    });
    cachedAiKey = apiKey;
  }
  return cachedAiClient;
}

function getCandidateModels() {
  const now = Date.now();
  const configured = String(process.env.GEMINI_MODEL || '').trim();
  const base = [];

  if (lastWorkingModel) {
    base.push(lastWorkingModel);
  }
  if (configured && !SLOW_OR_BROKEN_MODELS.has(configured)) {
    base.push(configured);
  }
  base.push(...FALLBACK_MODELS);
  if (configured && SLOW_OR_BROKEN_MODELS.has(configured)) {
    base.push(configured);
  }

  const unique = [...new Set(base)];
  const ready = unique.filter(m => (failedModelUntil.get(m) || 0) <= now);
  return ready.length ? ready : unique;
}

function buildGenerateConfig(model, systemInstruction, allowMinimalThinking = true) {
  const config = { systemInstruction };
  if (allowMinimalThinking && /^gemini-3\.(5|6|7|8)-flash/i.test(model)) {
    config.thinkingConfig = { thinkingLevel: 'MINIMAL' };
  }
  return config;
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

function mapChatError(error) {
  const errStatus = getErrorStatus(error);
  console.error('Gemini AI chat error:', errStatus, error.message);

  if (errStatus === 429) {
    return {
      status: 429,
      error: 'Gemini usage limit reached. Please try again later.'
    };
  }

  if (errStatus === 400 || errStatus === 401 || errStatus === 403) {
    return {
      status: 502,
      error: 'Gemini API key or request is invalid. Check your Gemini settings.'
    };
  }

  if (errStatus === 503 || errStatus === 504) {
    return {
      status: 503,
      error: 'Gemini AI is temporarily busy or timed out. Please try again.'
    };
  }

  return {
    status: 502,
    error: 'Dhruvs_AI could not get a response right now. Please try again.'
  };
}

async function prepareChatContext(req) {
  const rawMessage = String(req.body.message || '').trim();
  const chatId = req.body.chatId ? String(req.body.chatId).trim() : null;
  const mode = String(req.body.mode || 'default').trim();
  const parsedImage = parseUploadedImage(req.body.image);

  if (parsedImage?.error) {
    return { httpError: { status: 400, error: parsedImage.error } };
  }

  if (!rawMessage && !parsedImage) {
    return {
      httpError: {
        status: 400,
        error: 'Please type a message or attach an image first.'
      }
    };
  }

  if (rawMessage.length > 12000) {
    return {
      httpError: {
        status: 400,
        error: 'Message is too long. Keep it under 12,000 characters.'
      }
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    return {
      httpError: {
        status: 503,
        error: 'Gemini API is not configured. Add GEMINI_API_KEY to .env.'
      }
    };
  }

  let chat;

  if (chatId) {
    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return {
        httpError: {
          status: 404,
          error: 'Conversation not found. Start a new chat.'
        }
      };
    }

    chat = await Chat.findOne({
      _id: chatId,
      user: req.user._id
    });

    if (!chat) {
      return {
        httpError: {
          status: 404,
          error: 'Conversation not found. Start a new chat.'
        }
      };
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

  const recentMessages = chat.messages.slice(-16);
  // Only re-attach the single most recent image when current turn has no new image to keep payloads fast
  let attachedHistoryImage = false;
  const history = [];

  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const m = recentMessages[i];
    const parts = [{ text: m.text || ' ' }];
    if (
      !parsedImage &&
      !attachedHistoryImage &&
      i >= recentMessages.length - 4 &&
      m.imageUrl &&
      m.imageUrl.startsWith('data:')
    ) {
      const histImage = parseUploadedImage({ data: m.imageUrl });
      if (histImage && !histImage.error && histImage.data.length <= 750000) {
        parts.push({
          inlineData: {
            mimeType: histImage.mimeType,
            data: histImage.data
          }
        });
        attachedHistoryImage = true;
      }
    }
    history.unshift({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts
    });
  }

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

  return {
    chat,
    rawMessage,
    parsedImage,
    history,
    systemInstruction
  };
}

async function persistChatTurn(chat, rawMessage, parsedImage, reply) {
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
}

router.post('/', async (req, res) => {
  try {
    const ctx = await prepareChatContext(req);
    if (ctx.httpError) {
      return res.status(ctx.httpError.status).json({ error: ctx.httpError.error });
    }

    const ai = await getGenAIClient();
    const candidates = getCandidateModels();
    let reply = '';
    let lastError = null;

    for (const model of candidates) {
      for (const useThinking of [true, false]) {
        try {
          const config = buildGenerateConfig(model, ctx.systemInstruction, useThinking);
          const candidateResponse = await ai.models.generateContent({
            model,
            contents: ctx.history,
            config
          });
          const text = extractReplyText(candidateResponse);
          if (text) {
            reply = text;
            lastWorkingModel = model;
            failedModelUntil.delete(model);
            break;
          }
          break;
        } catch (err) {
          const errStatus = getErrorStatus(err);
          if (useThinking && errStatus === 400 && String(err?.message || '').toLowerCase().includes('argument')) {
            continue;
          }
          lastError = err;
          console.warn(`Gemini model ${model} failed (${errStatus || 'ERR'}):`, err.message);
          if (!isRetryableModelError(err, errStatus)) {
            throw err;
          }
          failedModelUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
          if (lastWorkingModel === model) lastWorkingModel = null;
          break;
        }
      }
      if (reply) break;
    }

    if (!reply) {
      throw lastError || new Error('The AI returned an empty response.');
    }

    await persistChatTurn(ctx.chat, ctx.rawMessage, ctx.parsedImage, reply);

    res.json({
      chatId: ctx.chat._id,
      title: ctx.chat.title,
      reply,
      messages: ctx.chat.messages
    });
  } catch (error) {
    const mapped = mapChatError(error);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

router.post('/stream', async (req, res) => {
  try {
    const ctx = await prepareChatContext(req);
    if (ctx.httpError) {
      return res.status(ctx.httpError.status).json({ error: ctx.httpError.error });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (event, payload) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const ai = await getGenAIClient();
    const candidates = getCandidateModels();
    let reply = '';
    let lastError = null;

    for (const model of candidates) {
      for (const useThinking of [true, false]) {
        let modelBuffer = '';
        try {
          const config = buildGenerateConfig(model, ctx.systemInstruction, useThinking);
          const stream = await ai.models.generateContentStream({
            model,
            contents: ctx.history,
            config
          });

          for await (const chunk of stream) {
            const delta = typeof chunk?.text === 'string' ? chunk.text : '';
            if (delta) {
              modelBuffer += delta;
              sendEvent('chunk', { text: delta });
            }
          }

          const trimmed = modelBuffer.trim();
          if (trimmed) {
            reply = trimmed;
            lastWorkingModel = model;
            failedModelUntil.delete(model);
            break;
          }
          break;
        } catch (err) {
          const errStatus = getErrorStatus(err);
          if (!modelBuffer && useThinking && errStatus === 400 && String(err?.message || '').toLowerCase().includes('argument')) {
            continue;
          }
          lastError = err;
          console.warn(`Gemini stream ${model} failed (${errStatus || 'ERR'}):`, err.message);

          // If partial tokens were already streamed, abort rather than duplicating text from another model
          if (modelBuffer.length > 0) {
            throw err;
          }
          if (!isRetryableModelError(err, errStatus)) {
            throw err;
          }
          failedModelUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
          if (lastWorkingModel === model) lastWorkingModel = null;
          break;
        }
      }
      if (reply) break;
    }

    if (!reply) {
      throw lastError || new Error('The AI returned an empty response.');
    }

    await persistChatTurn(ctx.chat, ctx.rawMessage, ctx.parsedImage, reply);

    sendEvent('done', {
      chatId: ctx.chat._id,
      title: ctx.chat.title,
      reply,
      messages: ctx.chat.messages
    });
    res.end();
  } catch (error) {
    const mapped = mapChatError(error);
    if (!res.headersSent) {
      return res.status(mapped.status).json({ error: mapped.error });
    }
    res.write(`event: error\ndata: ${JSON.stringify(mapped)}\n\n`);
    res.end();
  }
});

module.exports = router;
