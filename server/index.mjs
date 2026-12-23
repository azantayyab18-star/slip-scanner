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
 * `npm run ai-server` loads these from .env (gitignored).
 */
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const PORT = Number(process.env.PORT || 8787);
const API_KEY = process.env.GEMINI_API_KEY;
// Fastest model that returned correct receipt JSON in testing (~2 s). Lite models are enough
// because the app re-checks every amount against the receipt text.
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-flash-lite-latest';
const CLIENT_TOKEN = process.env.RECEIPTLY_CLIENT_TOKEN || '';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BREVO_API_KEY = process.env.BREVO_API_KEY || '';
const INVITE_FROM_EMAIL = process.env.INVITE_FROM_EMAIL || '';
const INVITE_APP_URL = process.env.RECEIPTLY_INVITE_URL || 'receiptly://account';
const INVITATIONS_READY = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && BREVO_API_KEY && INVITE_FROM_EMAIL);
const MAX_BODY = 64 * 1024;
const RATE_PER_MIN = Number(process.env.RATE_PER_MIN || 20);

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
- "total" is the printed purchase total before payment, not the card amount. Vouchers listed under "Paid by" (e.g. Re-turn "RR DISCOUNT") are payments, not discounts. "subtotal" is only a value labelled subtotal.
- Do not treat savings, points, change or cash tendered as totals.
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
  if (!API_KEY) throw Object.assign(new Error('AI parsing is not configured'), { status: 503 });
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

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

async function requireAuthenticatedUser(req, action) {
  const authorization = req.headers.authorization || '';
  const accessToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!accessToken) throw Object.assign(new Error(`Sign in before ${action}`), { status: 401 });

  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!userResponse.ok) throw Object.assign(new Error('The session is invalid or expired'), { status: 401 });
  const user = await userResponse.json();
  if (!user?.id || !user?.email) throw Object.assign(new Error('The signed-in account has no email'), { status: 401 });
  return user;
}

async function supabaseAdmin(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw Object.assign(new Error('Supabase returned an invalid response'), { status: 502 });
    }
  }
  if (!response.ok) {
    if (path === '/auth/v1/admin/generate_link' &&
        ['email_exists', 'user_already_exists'].includes(data?.error_code)) return null;
    console.error('Supabase failed:', options.method || 'GET', path.split('?')[0], response.status);
    const err = Object.assign(new Error('Supabase request failed'), { status: response.status });
    throw err;
  }
  return data;
}

async function sendInvitationEmail(email, organizationName, memberName) {
  const appUrl = new URL(INVITE_APP_URL);
  appUrl.searchParams.set('email', email);
  // Generate the credential without asking Supabase to send a second email.
  const invite = await supabaseAdmin('/auth/v1/admin/generate_link', {
    method: 'POST',
    body: JSON.stringify({ type: 'invite', email }),
  });
  if (invite !== null) {
    if (!invite?.hashed_token || invite.verification_type !== 'invite') {
      throw Object.assign(new Error('Invalid invitation response'), { status: 502 });
    }
    appUrl.searchParams.set('invite', invite.hashed_token);
  }
  const action = invite ? 'create a password' : 'sign in with your existing password';
  const org = escapeHtml(organizationName);
  const name = escapeHtml(memberName);
  const recipient = escapeHtml(email);
  const link = escapeHtml(appUrl.toString());
  const fromEmail = INVITE_FROM_EMAIL.match(/<([^>]+)>/)?.[1]?.trim() || INVITE_FROM_EMAIL.trim();
  let response;
  try {
    response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': BREVO_API_KEY,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'Slipora', email: fromEmail },
        to: [{ email }],
        subject: `Invitation to join ${organizationName.replace(/[\r\n]/g, ' ')} on Slipora`,
        htmlContent: `<p>Hi <strong>${name}</strong>,</p><p>You have been invited to join <strong>${org}</strong> on Slipora.</p><p><a href="${link}">Open Slipora</a>, then ${action} using ${recipient}.</p><p>Receipt details shared by team members are visible to the organisation's administrators. Receipt photos stay on each member's device.</p>`,
        textContent: `Hi ${memberName}, you have been invited to join ${organizationName} on Slipora. Open ${appUrl.toString()} and ${action} using ${email}.`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw Object.assign(new Error('Invitation email could not be sent'), { status: 502 });
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    console.error('Brevo failed:', response.status, text.slice(0, 300));
    throw Object.assign(new Error('Invitation email could not be sent'), { status: 502 });
  }
}

async function inviteOrganizationMember(req, body) {
  if (!INVITATIONS_READY) throw Object.assign(new Error('Organization invitations are not configured'), { status: 503 });
  const organizationId = typeof body?.organizationId === 'string' ? body.organizationId : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const memberName = typeof body?.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    throw Object.assign(new Error('A valid organization ID is required'), { status: 400 });
  }
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error('A valid email address is required'), { status: 400 });
  }
  if (memberName.length < 1 || memberName.length > 80) {
    throw Object.assign(new Error('A member name between 1 and 80 characters is required'), { status: 400 });
  }

  const user = await requireAuthenticatedUser(req, 'inviting a member');

  const memberParams = new URLSearchParams({
    organization_id: `eq.${organizationId}`,
    user_id: `eq.${user.id}`,
    select: 'role',
    limit: '1',
  });
  const memberships = await supabaseAdmin(`/rest/v1/organization_members?${memberParams}`);
  if (!Array.isArray(memberships) || memberships[0]?.role !== 'admin') {
    throw Object.assign(new Error('Only an organization administrator can invite members'), { status: 403 });
  }
  const existingMemberParams = new URLSearchParams({
    email: `eq.${email}`,
    select: 'organization_id',
    limit: '1',
  });
  const existingMemberships = await supabaseAdmin(`/rest/v1/organization_members?${existingMemberParams}`);
  if (Array.isArray(existingMemberships) && existingMemberships.length) {
    throw Object.assign(new Error('This email already belongs to an organization'), { status: 409 });
  }

  const orgParams = new URLSearchParams({ id: `eq.${organizationId}`, select: 'name', limit: '1' });
  const organizations = await supabaseAdmin(`/rest/v1/organizations?${orgParams}`);
  if (!Array.isArray(organizations) || !organizations[0]?.name) {
    throw Object.assign(new Error('Organization not found'), { status: 404 });
  }

  const invitationParams = new URLSearchParams({
    organization_id: `eq.${organizationId}`,
    email: `eq.${email}`,
    accepted_at: 'is.null',
    select: 'id',
    limit: '1',
  });
  const invitations = await supabaseAdmin(`/rest/v1/organization_invitations?${invitationParams}`);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  let invitationId;
  let created = false;
  if (Array.isArray(invitations) && invitations[0]?.id) {
    invitationId = invitations[0].id;
    await supabaseAdmin(`/rest/v1/organization_invitations?id=eq.${encodeURIComponent(invitationId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ expires_at: expiresAt, invited_by: user.id, display_name: memberName }),
    });
  } else {
    const inserted = await supabaseAdmin('/rest/v1/organization_invitations', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        organization_id: organizationId,
        email,
        display_name: memberName,
        invited_by: user.id,
        expires_at: expiresAt,
      }),
    });
    invitationId = Array.isArray(inserted) ? inserted[0]?.id : null;
    created = true;
  }
  if (!invitationId) throw Object.assign(new Error('Could not create the organization invitation'), { status: 502 });

  try {
    await sendInvitationEmail(email, organizations[0].name, memberName);
  } catch (error) {
    if (created) {
      try {
        await supabaseAdmin(`/rest/v1/organization_invitations?id=eq.${encodeURIComponent(invitationId)}`, {
          method: 'DELETE',
        });
      } catch (rollbackError) {
        console.error('Could not roll back unsent invitation:', rollbackError.message);
      }
    }
    throw error;
  }
  return { ok: true };
}

async function renameOrganizationMember(req, memberId, body) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw Object.assign(new Error('Team management is not configured'), { status: 503 });
  }
  const memberName = typeof body?.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
  if (typeof body?.name !== 'string' || memberName.length < 1) {
    throw Object.assign(new Error('A member name is required'), { status: 400 });
  }
  if (memberName.length > 80) {
    throw Object.assign(new Error('A member name must be 80 characters or fewer'), { status: 400 });
  }

  const user = await requireAuthenticatedUser(req, 'renaming a member');

  const callerParams = new URLSearchParams({
    user_id: `eq.${user.id}`,
    select: 'organization_id,role',
    limit: '1',
  });
  const callerMemberships = await supabaseAdmin(`/rest/v1/organization_members?${callerParams}`);
  const callerMembership = Array.isArray(callerMemberships) ? callerMemberships[0] : null;
  if (!callerMembership || callerMembership.role !== 'admin') {
    throw Object.assign(new Error('Only an organization administrator can rename members'), { status: 403 });
  }

  const targetParams = new URLSearchParams({
    organization_id: `eq.${callerMembership.organization_id}`,
    user_id: `eq.${memberId}`,
    select: 'user_id,email,display_name',
    limit: '1',
  });
  const targets = await supabaseAdmin(`/rest/v1/organization_members?${targetParams}`);
  if (!Array.isArray(targets) || !targets[0]) {
    throw Object.assign(new Error('Member not found'), { status: 404 });
  }

  const updateParams = new URLSearchParams({
    organization_id: `eq.${callerMembership.organization_id}`,
    user_id: `eq.${memberId}`,
  });
  const updated = await supabaseAdmin(`/rest/v1/organization_members?${updateParams}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ display_name: memberName }),
  });
  const member = Array.isArray(updated) ? updated[0] : null;
  if (!member) throw Object.assign(new Error('Could not rename the member'), { status: 502 });

  return {
    member: {
      id: member.user_id,
      name: member.display_name,
      email: member.email,
    },
  };
}

/**
 * Permanently delete the signed-in user's account.
 *
 * public.* tables reference auth.users with `on delete cascade`, so removing
 * the auth user also removes their memberships, invitations and synced
 * receipt records. Organisations they created are deleted; other members'
 * receipts in those organisations lose the organisation link (set null).
 */
async function deleteAccount(req) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw Object.assign(new Error('Account deletion is not configured'), { status: 503 });
  }
  const user = await requireAuthenticatedUser(req, 'deleting your account');
  try {
    await supabaseAdmin(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
      method: 'DELETE',
      // Supabase reads this from the JSON body; false performs a hard delete.
      body: JSON.stringify({ should_soft_delete: false }),
    });
  } catch (error) {
    // A missing auth user means the account is already gone: deletion is idempotent.
    if (error.status !== 404) {
      throw Object.assign(new Error('Could not delete the account'), { status: 502 });
    }
  }
  return { ok: true };
}

const server = createServer(async (req, res) => {
  try {
    const pathname = (req.url || '').split('?')[0];
    // Public so the host's health check (and the app's wake-up ping) work without the token.
    if (req.method === 'GET' && pathname === '/health') return send(res, 200, { ok: true, model: MODEL });
    if (CLIENT_TOKEN && req.headers['x-receiptly-token'] !== CLIENT_TOKEN) return send(res, 401, { error: 'Unauthorized' });
    const renameMatch = req.method === 'PATCH'
      ? pathname.match(/^\/v1\/org\/members\/([^/]+)\/name$/)
      : null;
    const isInvite = req.method === 'POST' && pathname === '/v1/org/invitations';
    const isParse = req.method === 'POST' && pathname === '/v1/parse-receipt';
    const isDeleteAccount = req.method === 'DELETE' && pathname === '/v1/account';
    if (!renameMatch && !isInvite && !isParse && !isDeleteAccount) return send(res, 404, { error: 'Not found' });
    if (rateLimited(req.socket.remoteAddress || 'unknown')) return send(res, 429, { error: 'Too many requests' });

    if (isDeleteAccount) {
      return send(res, 200, await deleteAccount(req));
    }

    const body = await readJson(req);
    if (renameMatch) {
      return send(res, 200, await renameOrganizationMember(req, decodeURIComponent(renameMatch[1]), body));
    }
    if (isInvite) {
      return send(res, 200, await inviteOrganizationMember(req, body));
    }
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

export { renameOrganizationMember, deleteAccount, inviteOrganizationMember };

const isMainModule = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  if (!API_KEY && !INVITATIONS_READY) {
    console.error('Set GEMINI_API_KEY or configure the Supabase invitation and email environment.');
    process.exit(1);
  }
  server.listen(PORT, () => console.log(`Receiptly AI backend on :${PORT} (model ${MODEL})`));
}
