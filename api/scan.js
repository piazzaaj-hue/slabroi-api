export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server missing GEMINI_API_KEY' });
  }

  try {
    const { frontImage, backImage } = req.body || {};
    if (!frontImage && !backImage) {
      return res.status(400).json({ error: 'Please provide at least one card image.' });
    }

    const parts = [
      {
        text: `You are an expert sports and TCG card grader (PSA, BGS, CGC, SGC). Analyze the provided front and back card images and return ONLY valid JSON with this exact schema:
{
  "title": "Year Set Player/Card Name #Number Parallel",
  "category": "Sports or TCG",
  "conditionNotes": "Short 1-2 sentence summary of centering, corners, edges, and surface defects visible",
  "estimatedRaw": 0,
  "estimated10": 0,
  "estimated9": 0,
  "estimated8": 0,
  "prob10": 25,
  "prob9": 55,
  "prob8": 20
}
Ensure prob10 + prob9 + prob8 equals 100. Use realistic market estimates in USD.`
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

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2
          }
        })
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data.error?.message || 'Gemini API error' });
    }

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to analyze card images', details: err.message });
  }
}