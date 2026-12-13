
const express = require('express');
const requireAuth = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.post('/generate', async (req, res) => {
  try {
    const prompt = String(req.body.prompt || '').trim();
    const style = String(req.body.style || 'realistic');
    const aspectRatio = String(req.body.aspectRatio || '1:1');

    if (!prompt) {
      return res.status(400).json({
        error: 'Please enter an image description.'
      });
    }

    if (prompt.length > 1800) {
      return res.status(400).json({
        error: 'Prompt is too long. Keep it under 1800 characters.'
      });
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;

    if (!accountId || !apiToken) {
      return res.status(503).json({
        error: 'Cloudflare settings are missing in .env.'
      });
    }

    const allowedStyles = {
      realistic: 'Photorealistic style',
      'digital-art': 'Professional digital art style',
      '3d': 'High quality 3D rendered style',
      anime: 'Beautiful anime illustration style',
      painting: 'Artistic painting style'
    };

    const allowedRatios = {
      '1:1': 'Square composition',
      '16:9': 'Wide landscape composition',
      '9:16': 'Vertical portrait composition'
    };

    const finalPrompt = [
      prompt,
      allowedStyles[style] || allowedStyles.realistic,
      allowedRatios[aspectRatio] || allowedRatios['1:1'],
      'High quality, detailed image.'
    ].join('. ');

    const model = '@cf/black-forest-labs/flux-1-schnell';

    const apiUrl =
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        prompt: finalPrompt,
        steps: 4
      }),
      signal: AbortSignal.timeout(120000)
    });

    const data = await response.json();

    if (!response.ok || !data.success || !data.result?.image) {
      console.error('Cloudflare image error:', data.errors);

      return res.status(response.status || 502).json({
        error: 'Image generation failed. Please try again.'
      });
    }

    const imageUrl =
      `data:image/jpeg;base64,${data.result.image}`;

    return res.json({
      success: true,
      imageUrl
    });

  } catch (error) {
    console.error('Image generation error:', error.message);

    return res.status(502).json({
      error: 'Could not generate image. Please try again.'
    });
  }
});

module.exports = router;
