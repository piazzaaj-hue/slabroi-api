const ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
  'capacitor://localhost',
  'http://localhost',
  'https://slabroi-web.vercel.app',
]);

const MAX_BODY_BYTES = 9 * 1024 * 1024;
const GEMINI_MODEL = 'gemini-2.5-flash';

function setCors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function readRawBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Buffer.from(JSON.stringify(req.body));
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error('Image payload exceeds 9 MB limit');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server missing GEMINI_API_KEY' });
  }

  let rawBuffer;
  try {
    rawBuffer = await readRawBody(req);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message });
  }

  if (rawBuffer.length > MAX_BODY_BYTES) {
    return res.status(413).json({ error: 'Image payload exceeds 9 MB limit' });
  }

  let parsedBody;
  try {
    parsedBody = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  try {
    const { frontImage, backImage, contents, generationConfig } = parsedBody || {};
    let requestContents = contents;

    if (!requestContents) {
      if (!frontImage && !backImage) {
        return res.status(400).json({ error: 'Please provide at least one card image.' });
      }
      const parts = [
        {
          text: `You are an expert sports and TCG card grader (PSA, BGS, CGC, SGC, TAG). Analyze the provided front and back card images and return ONLY valid JSON with this exact schema:
{
  "cardTitle": "Year Brand/Set Player/Character Parallel #Number Serial",
  "category": "Sports or TCG or Vintage",
  "yearBrandSet": "Set name",
  "playerOrCharacter": "Name",
  "cardNumber": "#Number",
  "parallelOrSerial": "Parallel or Base",
  "estimatedCenteringRatio": "L/R, T/B",
  "centeringNote": "Short note",
  "cornersNote": "Short note",
  "edgesNote": "Short note",
  "surfaceNote": "Short note",
  "conditionSummary": "1-2 concise sentences",
  "prob10": 25,
  "prob9": 55,
  "prob8": 20,
  "estimatedRawSale": 0,
  "estimatedGrade10": 0,
  "estimatedGrade9": 0,
  "estimatedGrade8": 0
}`
        }
      ];

      const appendImage = (dataUrl) => {
        if (!dataUrl || !dataUrl.includes(',')) return;
        const [meta, base64] = dataUrl.split(',');
        const mimeMatch = meta.match(/data:(.*?);base64/);
        parts.push({
          inlineData: {
            mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
            data: base64
          }
        });
      };

      if (frontImage) appendImage(frontImage);
      if (backImage) appendImage(backImage);
      requestContents = [{ role: 'user', parts }];
    }

    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: requestContents,
          generationConfig: generationConfig || {
            responseMimeType: 'application/json',
            temperature: 0.2
          }
        })
      }
    );

    const text = await upstream.text();
    res.status(upstream.status).setHeader('Content-Type', 'application/json');
    return res.send(text);
  } catch (err) {
    return res.status(502).json({ error: 'Failed to analyze card images', details: err.message });
  }
}
