// End-to-end check of every customer API through the gateway (:8000) plus the Live WebSocket.
// Local development only: needs ./infra/dev/run-local.sh running and TEST_SMS_CODE in .env.
// Usage: node infra/dev/e2e-customer.mjs
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const repo = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const env = Object.fromEntries(fs.readFileSync(repo + '/.env', 'utf8').split('\n').filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const G = 'http://localhost:8000';
const results = [];
let token;
async function call(name, method, path, body, { auth = true, idem = false, lang = 'uz', expect = [200, 201, 204] } = {}) {
  const h = { 'Accept-Language': lang };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (auth && token) h.Authorization = `Bearer ${token}`;
  if (idem) h['Idempotency-Key'] = randomUUID();
  const t0 = Date.now();
  const r = await fetch(G + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const ms = Date.now() - t0;
  const j = r.status === 204 ? null : await r.json().catch(() => null);
  const ok = expect.includes(r.status);
  results.push({ ok, name, status: r.status, ms, note: ok ? '' : JSON.stringify(j?.error ?? j).slice(0, 160) });
  return j;
}
const phone = '+99890' + String(Math.floor(1000000 + Math.random() * 8999999));
// Accounts
const ch = await call('auth.otp', 'POST', '/v1/auth/otp', { phone, purpose: 'login' }, { auth: false, idem: true, expect: [200, 202] });
const s = await call('auth.verify', 'POST', '/v1/auth/otp/verify', { challenge_id: ch.challenge_id, code: env.TEST_SMS_CODE, device_id: randomUUID() }, { auth: false, idem: true });
token = s.access_token;
const s2 = await call('auth.refresh', 'POST', '/v1/auth/refresh', { refresh_token: s.refresh_token }, { auth: false, idem: true });
token = s2?.access_token ?? token;
await call('auth.error.ru', 'POST', '/v1/auth/otp/verify', { challenge_id: ch.challenge_id, code: '000000', device_id: randomUUID() }, { auth: false, idem: true, lang: 'ru', expect: [400, 401, 409, 410, 422, 429] });
// Kitchen catalog
const cats = await call('catalog.categories', 'GET', '/v1/catalog/categories');
await call('catalog.products', 'GET', '/v1/catalog/products');
const rec = await call('recipes.list', 'GET', '/v1/recipes?cuisine=uz&max_minutes=120&exclude_allergens=gluten&limit=5');
await call('recipes.search.en', 'GET', '/v1/recipes?q=plov', undefined, { lang: 'en' });
const plov = await call('recipes.detail', 'GET', '/v1/recipes/plov');
await call('recipes.match', 'POST', '/v1/recipes/match', { product_slugs: ['rice', 'beef', 'carrot', 'onion'] });
await call('favorites.put', 'PUT', `/v1/me/favorites/${plov.id}`);
await call('favorites.list', 'GET', '/v1/me/favorites');
await call('favorites.delete', 'DELETE', `/v1/me/favorites/${plov.id}`);
// Scan (tiny valid JPEG made by sips earlier)
// Any small JPEG works; the mock provider picks products from the image hash.
const img = fs.existsSync(repo + '/.local/scan-test.jpg') ? fs.readFileSync(repo + '/.local/scan-test.jpg').toString('base64') : '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const scan = await call('scan', 'POST', '/v1/scans', { image_base64: img }, { idem: true });
// Cooking session + actions
const sid = randomUUID();
const sess = await call('session.start', 'POST', '/v1/me/cooking-sessions', { session_id: sid, recipe_id: plov.id, products: ['rice', 'beef'] });
await call('session.start.replay', 'POST', '/v1/me/cooking-sessions', { session_id: sid, recipe_id: plov.id });
let v = sess.version;
const a1 = await call('session.advance', 'POST', `/v1/me/cooking-sessions/${sid}/actions`, { action_id: randomUUID(), base_version: v, type: 'advance' });
v = a1.session.version;
await call('session.stale', 'POST', `/v1/me/cooking-sessions/${sid}/actions`, { action_id: randomUUID(), base_version: v - 1, type: 'advance' }, { expect: [409] });
const a2 = await call('session.timer', 'POST', `/v1/me/cooking-sessions/${sid}/actions`, { action_id: randomUUID(), base_version: v, type: 'start_timer', seconds: 60 });
v = a2.session.version;
await call('session.get', 'GET', `/v1/me/cooking-sessions/${sid}`);
await call('sessions.list', 'GET', '/v1/me/cooking-sessions?status=active,paused');
// Live
const tk = await call('live.ticket', 'POST', '/v1/live/tickets', { session_id: sid });
const live = await new Promise((resolve) => {
  const got = [];
  const ws = new WebSocket(`${tk.ws_url}?ticket=${tk.ticket}&lang=uz`);
  const done = (why) => { try { ws.close(); } catch {} resolve({ got, why }); };
  setTimeout(() => done('timeout'), 25000);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    got.push(m);
    if (m.type === 'snapshot' && got.length === 1) ws.send(JSON.stringify({ type: 'utterance', request_id: randomUUID().slice(0, 16), text: 'Zirani qachon solaman?' }));
    if (m.type === 'suggestion' && got.filter((x) => x.type === 'suggestion').length === 1) ws.send(JSON.stringify({ type: 'utterance', request_id: randomUUID().slice(0, 16), text: 'keyingi' }));
    if (m.type === 'suggestion' && got.filter((x) => x.type === 'suggestion').length === 2) done('ok');
    if (m.type === 'degraded' || m.type === 'error') done(m.type);
  };
  ws.onerror = () => done('ws-error');
});
results.push({ ok: live.why === 'ok', name: 'live.ws', status: live.why, ms: 0, note: live.got.map((m) => m.type + (m.suggestion ? `(${m.status},applied=${!!m.applied}): ${m.suggestion.text.slice(0, 70)}` : '')).join(' | ') });
const fin = await call('session.finish', 'POST', `/v1/me/cooking-sessions/${sid}/actions`, { action_id: randomUUID(), base_version: (await (await fetch(`${G}/v1/me/cooking-sessions/${sid}`, { headers: { Authorization: `Bearer ${token}` } })).json()).version, type: 'finish' });
// Commerce
await call('plans', 'GET', '/v1/plans', undefined, { auth: false });
await call('subscription', 'GET', '/v1/me/subscription');
const pur = await call('purchase', 'POST', '/v1/me/purchases', { plan_code: 'premium_month', provider: 'test' }, { idem: true });
await call('purchase.confirm', 'POST', `/v1/me/purchases/${pur.id}/test-confirm`, { result: 'succeeded' });
await call('purchase.get', 'GET', `/v1/me/purchases/${pur.id}`);
await call('purchase.again', 'POST', '/v1/me/purchases', { plan_code: 'premium_month', provider: 'test' }, { idem: true, expect: [409] });
await call('restore', 'POST', '/v1/me/subscription/restore');
const bonus = await call('bonus', 'GET', '/v1/me/bonus');
await call('bonus.entries', 'GET', '/v1/me/bonus/entries?limit=10');
await call('bonus.referral.invalid', 'POST', '/v1/me/bonus/referral', { code: 'ZZZZZZZZ' }, { idem: true, expect: [409, 404, 400] });
await call('bonus.redeem', 'POST', '/v1/me/bonus/redemptions', { amount: 50, purpose: 'ai_credits' }, { idem: true });
await call('bonus.redeem.too.much', 'POST', '/v1/me/bonus/redemptions', { amount: 999999, purpose: 'ai_credits' }, { idem: true, expect: [409] });
// Operations
for (const k of ['app_config', 'home', 'device_card']) await call('content.' + k, 'GET', `/v1/content/${k}`, undefined, { auth: false, lang: 'ru' });
await call('waitlist.get', 'GET', '/v1/me/waitlist');
await call('waitlist.put', 'PUT', '/v1/me/waitlist', { name: 'E2E', phone: '90 111 22 33', city: 'Toshkent', channels: ['push'], device_launch_consent: true, marketing_consent: false, text_version: 'v1.2' });
await call('waitlist.delete', 'DELETE', '/v1/me/waitlist');
const tkt = await call('tickets.create', 'POST', '/v1/me/tickets', { type: 'app', subject: 'E2E', message: 'test' }, { idem: true });
await call('tickets.list', 'GET', '/v1/me/tickets');
await call('tickets.reply', 'POST', `/v1/me/tickets/${tkt.id}/messages`, { message: 'yana' }, { idem: true });
await call('tickets.get', 'GET', `/v1/me/tickets/${tkt.id}`);
// Profile and preferences (Accounts) and the inbox (Operations)
const prof = await call('profile.get', 'GET', '/v1/me/profile');
const prof2 = await call('profile.patch', 'PATCH', '/v1/me/profile', { name: 'E2E Test', experience: 'pro', allergies: ['gluten', 'fish'], base_version: prof.version });
await call('profile.conflict', 'PATCH', '/v1/me/profile', { name: 'Stale', base_version: prof.version }, { expect: [409] });
await call('profile.bad.code', 'PATCH', '/v1/me/profile', { allergies: ['plastic'], base_version: prof2.version }, { expect: [400] });
const inbox = await call('inbox.list', 'GET', '/v1/me/notifications?limit=20');
if (inbox?.items?.[0]) await call('inbox.read', 'POST', `/v1/me/notifications/${inbox.items[0].id}/read`);
await call('inbox.read-all', 'POST', '/v1/me/notifications/read-all');
await call('auth.logout', 'POST', '/v1/auth/logout', { refresh_token: s2?.refresh_token ?? s.refresh_token }, { auth: false, idem: true });
for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${String(r.status).padEnd(7)} ${String(r.ms).padStart(5)}ms ${r.name.padEnd(24)} ${r.note}`);
console.log('scan source:', JSON.stringify(scan?.source ?? null), 'products:', (scan?.products ?? []).map((p) => p.slug).join(','));
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
