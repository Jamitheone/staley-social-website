import { storeLead, isTest, leadLost } from './_own.js';
// Vercel serverless: Staley OS ads-intake form → our own lead store (backup path in _own.js).
// Sent AFTER a client says yes to ads. Then generates a draft keyword/ads plan from the answers,
// stored as its own 'ads-plan' line.
async function generateAdsPlan(business, answers) {
  const answersText = Object.entries(answers)
    .filter(([, v]) => v && String(v).trim())
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');

  const schema = {
    type: 'object',
    properties: {
      platforms_recommended: { type: 'array', items: { type: 'string' } },
      primary_keywords: { type: 'array', items: { type: 'string' } },
      negative_keywords: { type: 'array', items: { type: 'string' } },
      ad_groups: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            keywords: { type: 'array', items: { type: 'string' } },
            headlines: { type: 'array', items: { type: 'string' } },
            descriptions: { type: 'array', items: { type: 'string' } },
          },
          required: ['name', 'keywords', 'headlines', 'descriptions'],
        },
      },
      targeting_summary: { type: 'string' },
      daily_budget_split: { type: 'string' },
      next_steps: { type: 'array', items: { type: 'string' } },
    },
    required: [
      'platforms_recommended', 'primary_keywords', 'negative_keywords',
      'ad_groups', 'targeting_summary', 'daily_budget_split', 'next_steps',
    ],
    // ponytail: no additionalProperties — Gemini responseSchema (OpenAPI subset) rejects it with a 400
  };

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [{
            text: `Draft a Google/Meta ads keyword and targeting plan for this client based on their intake answers. Ground every keyword and ad group in what they actually said — don't invent services or areas they didn't mention.\n\n${business}\n\n${answersText}`,
          }],
        }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      }),
    }
  );
  if (!resp.ok) {
    console.error('Gemini ads-plan call failed', resp.status, await resp.text().catch(() => ''));
    return null;
  }
  const data = await resp.json();
  const text = data.candidates && data.candidates[0] && data.candidates[0].content.parts[0].text;
  return text ? JSON.parse(text) : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { contactName, email, phone, business, answers, honey } = req.body || {};
  if (honey) return res.status(200).json({ ok: true }); // bot trap
  if (!email || !business) return res.status(400).json({ error: 'Missing required fields' });

  const fields = { contactName, email, phone, business, answers };
  const stored = await storeLead('ads-intake', fields);
  if (isTest(email)) return res.status(stored ? 200 : 502).json({ ok: !!stored, stored: !!stored, test: true });
  if (!stored) {
    leadLost('ads-intake', fields);
    return res.status(502).json({ error: 'Could not save your intake, please email jameson@thestaleysocial.com' });
  }
  // draft keyword/ads plan from the same answers, kept as its own line in our store. Best effort, never blocks the submit.
  if (answers && typeof answers === 'object') {
    try {
      const plan = await generateAdsPlan(business, answers);
      if (plan) await storeLead('ads-plan', { email, business, plan });
    } catch (err) {
      console.error('ads-plan generation failed', err);
    }
  }
  return res.status(200).json({ ok: true, stored: true, via: stored });
}
