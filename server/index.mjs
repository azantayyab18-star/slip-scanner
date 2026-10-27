#!/usr/bin/env node
/**
 * Receiptly optional AI backend. Zero dependencies (Node 20+).
 *
 * Holds the Gemini API key so it never ships inside the mobile app. Receives
 * OCR text only (never images) and returns a structured extraction. The app
 * independently verifies that every returned amount is printed in the text.
 *
 *   GEMINI_API_KEY=...  [GEMINI_MODEL=gemini-3.1-flash-lite]
 *   [GEMINI_FALLBACK_MODEL=gemini-flash-lite-latest]  [PORT=8787]
 *   [RECEIPTLY_CLIENT_TOKEN=shared-secret]  node server/index.mjs
 *
 * `npm run ai-server` loads these from .env.local (gitignored).
 */
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const API_KEY = process.env.GEMINI_API_KEY;
// Fastest model that returned correct receipt JSON in testing (~2 s). Lite models are enough
// because the app re-checks every amount against the receipt text.
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-flash-lite-latest';
const CLIENT_TOKEN = process.env.RECEIPTLY_CLIENT_TOKEN || '';
const MAX_BODY = 64 * 1024;
const RATE_PER_MIN = Number(process.env.RATE_PER_MIN || 20);

if (!API_KEY) {
  console.error('GEMINI_API_KEY is not set. Refusing to start.');
  process.exit(1);
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    merchant: { type: 'STRING', nullable: true },
    date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
    currency: { type: 'STRING', nullable: true },
    subtotal: { type: 'STRING', nullable: true },
    discount: { type: 'STRING', nullable: true, description: 'Total of all discounts/savings, as a positive amount' },
    vat: { type: 'STRING', nullable: true },
    total: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { description: { type: 'STRING' }, amount: { type: 'STRING' }, quantity: { type: 'NUMBER', nullable: true } },
        required: ['description', 'amount'],
      },
    },
    vatLines: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          rate: { type: 'STRING', nullable: true },
          net: { type: 'STRING', nullable: true },
          vat: { type: 'STRING', nullable: true },
          gross: { type: 'STRING', nullable: true },
        },
      },
    },
  },
};

function prompt(text, currency, region) {
  return `You extract data from OCR text of a shopping receipt (region ${region}, default currency ${currency}).
Rules:
- Only report values that are explicitly printed in the text. Use null when a value is not printed.
- Never calculate, estimate or infer VAT. Only report VAT amounts that are printed.
- Copy amounts exactly as printed, formatted with a dot and two decimals (e.g. "12.30").
- "total" is the final amount paid. "subtotal" is only a value labelled subtotal.
- Do not treat savings, points, change or cash tendered as items or totals.
- "discount" is the printed total of savings/discounts (e.g. "TOTAL SAVINGS"); if only separate discount lines are printed, use the largest single one only if there is exactly one, otherwise null.
- date must be YYYY-MM-DD; receipts in IE/GB use day-first dates.

OCR text:
"""
${text}
"""`;
}

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_PER_MIN;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

/** Overloaded / rate-limited / timed-out responses are worth one retry on the fallback model. */
const RETRYABLE = new Set([429, 500, 503, 504]);

async function requestModel(model, text, currency, region) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt(text, currency, region) }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: SCHEMA,
          // Extraction needs no reasoning; keep latency low.
          thinkingConfig: { thinkingLevel: 'minimal' },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, status: 504 };
  }
}

async function callGemini(text, currency, region) {
  let r = await requestModel(MODEL, text, currency, region);
  if (!r.ok && RETRYABLE.has(r.status) && FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) {
    console.warn(`${MODEL} returned ${r.status}; retrying with ${FALLBACK_MODEL}`);
    r = await requestModel(FALLBACK_MODEL, text, currency, region);
  }
  if (!r.ok) throw Object.assign(new Error(`Gemini error ${r.status}`), { status: 502 });
  const data = await r.json();
  const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  try {
    return JSON.parse(out);
  } catch {
    throw Object.assign(new Error('Model returned non-JSON output'), { status: 502 });
  }
}

const server = createServer(async (req, res) => {
  try {
    // Public so the host's health check (and the app's wake-up ping) work without the token.
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, model: MODEL });
    if (CLIENT_TOKEN && req.headers['x-receiptly-token'] !== CLIENT_TOKEN) return send(res, 401, { error: 'Unauthorized' });
    if (req.method !== 'POST' || req.url !== '/v1/parse-receipt') return send(res, 404, { error: 'Not found' });
    if (rateLimited(req.socket.remoteAddress || 'unknown')) return send(res, 429, { error: 'Too many requests' });

    const body = await readJson(req);
    const text = typeof body?.text === 'string' ? body.text.slice(0, 12_000) : '';
    if (!text.trim()) return send(res, 400, { error: 'text is required' });
    const currency = /^[A-Z]{3}$/.test(body.currency) ? body.currency : 'EUR';
    const region = /^[A-Z]{2,5}$/.test(body.region) ? body.region : 'IE';

    const receipt = await callGemini(text, currency, region);
    return send(res, 200, { receipt });
  } catch (e) {
    console.error(e.message);
    return send(res, e.status || 500, { error: e.status ? e.message : 'Internal error' });
  }
});

server.listen(PORT, () => console.log(`Receiptly AI backend on :${PORT} (model ${MODEL})`));
