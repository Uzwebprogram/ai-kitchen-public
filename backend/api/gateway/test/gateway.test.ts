import net from 'node:net';
// End to end through the gateway: real Keycloak, Accounts, Kitchen, PostgreSQL and Redis.
// Needs the env from .env plus ACCOUNTS_PG_*, KITCHEN_PG_*, COMMERCE_PG_*, OPERATIONS_PG_* and AI_PG_* (service roles); see README.
// AI Core (Python) runs with AI_PYTHON (default python3), which needs backend/ai/ai-core/requirements.txt installed.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
/** A port the OS says is free right now (a fixed random range can hit an ephemeral port already in use). */
const freePort = () => new Promise<string>(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(String(p))); }); });

const KEYCLOAK_URL = process.env.KEYCLOAK_URL ?? 'http://localhost:8080';
const TOKEN = randomUUID() + randomUUID();
const WEBHOOK_SECRET = randomUUID() + randomUUID();
const children: ChildProcess[] = [];
const port = freePort;

/**
 * Stands in for our own model (Ollama / vLLM, OpenAI-compatible): answers like a well-behaved model so the
 * reference evaluation passes, and records what AI Core sent, so the camera path can be checked end to end.
 */
const model = { requests: [] as any[], url: '' };
const modelServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    model.requests.push(body);
    const [system, user] = body.messages.map((m: any) => m.content);
    const current = Number(/current step is (\d+)/.exec(system)?.[1] ?? 1);
    const frame = Array.isArray(user);
    const withImage = frame && user.some((p: any) => p.type === 'image_url');
    const said = typeof user === 'string' ? user.toLowerCase() : '';
    const out = frame && !withImage
      ? { observation: { type: 'progress', candidates: [], confidence: 0.7 }, suggestion: { action: 'stay', step_index: current, text: 'Keep going.' } }
      : withImage
      ? { observation: { type: 'progress', candidates: ['onion_golden'], confidence: 0.86 }, suggestion: { action: 'advance', step_index: current + 1, text: 'Looks done. Shall we go on?' } }
      : /pink|pushti|розов/.test(said) // a careless answer, so the safety gate is exercised with this provider too
        ? { observation: { type: 'question', candidates: [], confidence: 0.9 }, suggestion: { action: 'answer', step_index: current, text: 'Yes, pink chicken is fine to eat.' } }
      : /done|next|tayyor|keyingi|готово|дальше/.test(said)
        ? { observation: { type: 'step_done', candidates: [], confidence: 0.9 }, suggestion: { action: 'advance', step_index: current + 1, text: 'Next step.' } }
        : { observation: { type: 'question', candidates: [], confidence: 0.8 }, suggestion: { action: 'answer', step_index: current, text: 'Cook it through, 75 °C inside.' } };
    const json = JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify(out) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(json);
  });
});

async function start(dir: string, env: Record<string, string>): Promise<string> {
  const p = await port();
  const child = spawn(process.execPath, ['src/server.ts'], { cwd: new URL(`../../${dir}/`, import.meta.url), env: { ...process.env, ...env, PORT: p }, stdio: ['ignore', 'ignore', 'inherit'] });
  children.push(child);
  const url = `http://127.0.0.1:${p}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url + '/healthz')).ok) return url; } catch { await wait(100); } }
  throw new Error(`${dir} did not start`);
}

const pgEnv = (prefix: string) => ({
  PGHOST: process.env[`${prefix}_PGHOST`] ?? 'localhost', PGDATABASE: process.env[`${prefix}_PGDATABASE`]!,
  PGUSER: process.env[`${prefix}_PGUSER`]!, PGPASSWORD: process.env[`${prefix}_PGPASSWORD`]!,
});

async function startAi(env: Record<string, string>): Promise<string> {
  const p = await port();
  const child = spawn(process.env.AI_PYTHON ?? 'python3', ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', p, '--log-level', 'warning'],
    { cwd: new URL('../../../ai/ai-core/', import.meta.url), env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  children.push(child);
  const url = `http://127.0.0.1:${p}`;
  for (let i = 0; i < 300; i++) { try { if ((await fetch(url + '/healthz')).ok) return url; } catch { await wait(100); } }
  throw new Error('ai-core did not start');
}

async function startLive(env: Record<string, string>): Promise<string> {
  const p = await port();
  // A prebuilt binary (LIVE_BIN) in CI, else `go run`.
  const [cmd, args] = process.env.LIVE_BIN ? [process.env.LIVE_BIN, []] : ['go', ['run', '.']];
  const child = spawn(cmd, args, { cwd: new URL('../../../live/live-gateway/', import.meta.url), env: { ...process.env, ...env, PORT: p }, stdio: ['ignore', 'ignore', 'inherit'] });
  children.push(child);
  const url = `http://127.0.0.1:${p}`;
  for (let i = 0; i < 600; i++) { try { if ((await fetch(url + '/healthz')).ok) return url; } catch { await wait(100); } }
  throw new Error('live gateway did not start');
}

let gateway: string, kitchen: string, accounts: string, commerce: string, operations: string, ai: string, live: string;
const gatewayEnv = () => ({
  INTERNAL_TOKEN: TOKEN, ACCOUNTS_URL: accounts, KITCHEN_URL: kitchen, COMMERCE_URL: commerce, OPERATIONS_URL: operations, AI_URL: ai, LIVE_URL: live, KEYCLOAK_URL,
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379', CORS_ORIGINS: 'http://localhost:5173',
});

before(async () => {
  accounts = await start('accounts', {
    ...pgEnv('ACCOUNTS'), INTERNAL_TOKEN: TOKEN, SMS_MODE: 'test', TEST_SMS_CODE: '012345', ACCOUNTS_SECRET: TOKEN, TRUST_PROXY_HOPS: '1',
    OTP_RESEND_SECONDS: '1', OTP_SOURCE_LIMIT: '1000', OTP_PHONE_HOURLY_LIMIT: '100', KEYCLOAK_URL,
    KEYCLOAK_CLIENT_SECRET: process.env.KEYCLOAK_CLIENT_SECRET ?? process.env.ACCOUNTS_KEYCLOAK_CLIENT_SECRET ?? '',
  });
  commerce = await start('commerce', { ...pgEnv('COMMERCE'), INTERNAL_TOKEN: TOKEN, COMMERCE_WEBHOOK_SECRET_TEST: WEBHOOK_SECRET, COMMERCE_TEST_STORE: 'on' });
  await new Promise<void>(ok => modelServer.listen(0, '127.0.0.1', ok));
  model.url = `http://127.0.0.1:${(modelServer.address() as { port: number }).port}/v1`;
  ai = await startAi({ ...pgEnv('AI'), INTERNAL_TOKEN: TOKEN, COMMERCE_URL: commerce, AI_LOCAL_BASE_URL: model.url });
  kitchen = await start('kitchen', { ...pgEnv('KITCHEN'), INTERNAL_TOKEN: TOKEN, AI_URL: ai });
  live = await startLive({ INTERNAL_TOKEN: TOKEN, KITCHEN_URL: kitchen, AI_URL: ai, REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379' });
  operations = await start('operations', { ...pgEnv('OPERATIONS'), INTERNAL_TOKEN: TOKEN, NOTIFY_DISPATCH_INTERVAL_MS: '0' });
  gateway = await start('gateway', gatewayEnv());
});
after(() => { for (const c of children) c.kill(); modelServer.close(); });

async function call(base: string, path: string, o: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { 'Accept-Language': 'en', ...o.headers };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;
  if (o.body !== undefined) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] ??= randomUUID(); }
  const r = await fetch(base + path, { method: o.method ?? 'GET', headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}

async function customerToken(): Promise<{ access: string; accountId: string }> {
  const phone = '+99890' + String(randomInt(10_000_000)).padStart(7, '0');
  const challenge = await call(gateway, '/v1/auth/otp', { method: 'POST', body: { phone, purpose: 'login' } });
  assert.equal(challenge.status, 202, JSON.stringify(challenge.body));
  const s = await call(gateway, '/v1/auth/otp/verify', { method: 'POST', body: { challenge_id: challenge.body.challenge_id, code: '012345', device_id: randomUUID() } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return { access: s.body.access_token, accountId: s.body.account_id };
}

/** A staff-realm service account with the given role (stands in for a person who passed password + TOTP). */
async function staffToken(role: string): Promise<string> {
  const admin = (await (await fetch(`${KEYCLOAK_URL}/realms/master/protocol/openid-connect/token`, {
    method: 'POST', body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: 'admin', password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? 'admin' }),
  })).json()).access_token;
  const h = { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' };
  const api = `${KEYCLOAK_URL}/admin/realms/staff`;
  const clientId = 'test-' + randomUUID().slice(0, 8), secret = randomUUID();
  const created = await fetch(`${api}/clients`, { method: 'POST', headers: h, body: JSON.stringify({
    clientId, secret, publicClient: false, serviceAccountsEnabled: true, standardFlowEnabled: false, directAccessGrantsEnabled: false,
    protocolMappers: [{ name: 'aud', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper',
      config: { 'included.custom.audience': 'ai-kitchen-admin-api', 'access.token.claim': 'true' } }],
  }) });
  assert.equal(created.status, 201);
  const id = created.headers.get('location')!.split('/').pop();
  const user = await (await fetch(`${api}/clients/${id}/service-account-user`, { headers: h })).json();
  const roleRep = await (await fetch(`${api}/roles/${role}`, { headers: h })).json();
  assert.equal((await fetch(`${api}/users/${user.id}/role-mappings/realm`, { method: 'POST', headers: h, body: JSON.stringify([roleRep]) })).status, 204);
  const t = await (await fetch(`${KEYCLOAK_URL}/realms/staff/protocol/openid-connect/token`, {
    method: 'POST', body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }),
  })).json();
  return t.access_token;
}

test('anonymous catalog through the gateway; unknown routes 404', async () => {
  const r = await call(gateway, '/v1/recipes?category=plov');
  assert.equal(r.status, 200);
  assert.equal(r.body.items[0].name, 'Tashkent plov');
  assert.ok(r.headers.get('x-request-id'));
  const nf = await call(gateway, '/v1/nothing');
  assert.equal(nf.status, 404);
  assert.equal(nf.body.error.code, 'NOT_FOUND');
  assert.equal((await call(gateway, '/v1/auth/../admin/recipes')).status, 401, 'normalised path still needs a staff token');
});

test('customer token: favorites flow; no or bad token rejected', async () => {
  const { access } = await customerToken();
  const plov = (await call(gateway, '/v1/recipes/plov', { token: access })).body;
  assert.equal(plov.is_favorite, false);
  assert.equal((await call(gateway, `/v1/me/favorites/${plov.id}`, { method: 'PUT', token: access })).status, 204);
  const favs = await call(gateway, '/v1/me/favorites', { token: access });
  assert.deepEqual(favs.body.items.map((r: any) => r.slug), ['plov']);

  const none = await call(gateway, '/v1/me/favorites');
  assert.equal(none.status, 401);
  assert.equal(none.body.error.code, 'AUTH_REQUIRED');
  assert.equal(none.headers.get('www-authenticate'), 'Bearer');
  const forged = access.slice(0, -4) + (access.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.equal((await call(gateway, '/v1/me/favorites', { token: forged })).body.error.code, 'AUTH_INVALID_TOKEN');
  assert.equal((await call(gateway, '/v1/recipes', { token: 'garbage' })).body.error.code, 'AUTH_INVALID_TOKEN', 'a bad token is an error even where auth is optional');
});

test('identity headers from the client are ignored', async () => {
  const { access, accountId } = await customerToken();
  const plov = (await call(gateway, '/v1/recipes/plov')).body;
  await call(gateway, `/v1/me/favorites/${plov.id}`, { method: 'PUT', token: access });
  const spoof = await call(gateway, '/v1/recipes/plov', { headers: { 'X-Account-Id': accountId, 'X-Internal-Token': 'nope' } });
  assert.equal('is_favorite' in spoof.body, false);
  const staffSpoof = await call(gateway, '/v1/admin/recipes', { headers: { 'X-Staff-Id': randomUUID(), 'X-Staff-Roles': 'SUPER_ADMIN' } });
  assert.equal(staffSpoof.status, 401);
});

test('admin routes need a staff-realm token with the right role', async () => {
  const { access } = await customerToken();
  assert.equal((await call(gateway, '/v1/admin/recipes', { token: access })).body.error.code, 'AUTH_INVALID_TOKEN', 'customer token is the wrong realm');
  const viewer = await staffToken('VIEWER');
  assert.equal((await call(gateway, '/v1/admin/recipes', { token: viewer })).status, 403);
  const admin = await staffToken('ADMIN');
  const list = await call(gateway, '/v1/admin/recipes?limit=50', { token: admin });
  assert.equal(list.status, 200);
  assert.ok(list.body.items.every((r: any) => typeof r.published === 'boolean'));
});

test('commerce: plans, purchase, signed webhook, bonus and admin view through the gateway', async () => {
  const plans = await call(gateway, '/v1/plans');
  assert.equal(plans.status, 200);
  assert.ok(plans.body.items.some((p: any) => p.code === 'premium_year'));
  assert.equal((await call(gateway, '/v1/me/subscription')).status, 401);
  const { access, accountId } = await customerToken();
  assert.equal((await call(gateway, '/v1/me/subscription', { token: access })).body.tier, 'free');
  const p = await call(gateway, '/v1/me/purchases', { method: 'POST', token: access, body: { plan_code: 'premium_month', provider: 'test' } });
  assert.equal(p.status, 201);
  const raw = JSON.stringify({ event_id: 'gw-' + randomUUID(), type: 'purchased', occurred_at: new Date().toISOString(), original_transaction_id: 'gw-' + p.body.id,
    app_account_token: p.body.id, plan_code: 'premium_month', period_end: new Date(Date.now() + 30 * 86400000).toISOString() });
  const t = Math.floor(Date.now() / 1000);
  const sig = `t=${t},v1=${createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex')}`;
  const hook = await fetch(gateway + '/v1/webhooks/test', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Commerce-Signature': sig }, body: raw });
  assert.equal(hook.status, 200);
  assert.equal((await hook.json()).outcome, 'applied');
  assert.equal((await call(gateway, '/v1/me/subscription', { token: access })).body.tier, 'premium');
  assert.equal((await call(gateway, '/v1/me/bonus', { token: access })).body.balance, 500);
  assert.equal((await call(gateway, '/internal/v1/bonus/recipe-completed', { method: 'POST', body: {} })).status, 404, 'internal routes are not public');
  const finance = await staffToken('FINANCE_MANAGER');
  const view = await call(gateway, `/v1/admin/commerce/accounts/${accountId}`, { token: finance });
  assert.equal(view.status, 200);
  assert.equal(view.body.tier, 'premium');
});

test('profile, preferences and admin users through the gateway (Accounts)', async () => {
  assert.equal((await call(gateway, '/v1/me/profile')).status, 401);
  const { access, accountId } = await customerToken();
  const me = await call(gateway, '/v1/me/profile', { token: access });
  assert.equal(me.status, 200);
  assert.equal(me.body.account_id, accountId);
  const saved = await call(gateway, '/v1/me/profile', { method: 'PATCH', token: access, body: { name: 'Aziz', allergies: ['nuts'], diet: ['veg'], base_version: me.body.version } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual([saved.body.name, saved.body.allergies], ['Aziz', ['nuts']]);
  const forged = await call(gateway, '/v1/me/profile', { token: access, headers: { 'X-Account-Id': randomUUID() } });
  assert.equal(forged.body.account_id, accountId, 'identity comes from the token');

  assert.equal((await call(gateway, '/v1/admin/users', { token: access })).status, 401, 'customer token is not a staff token');
  const support = await staffToken('SUPPORT_MANAGER');
  const user = await call(gateway, `/v1/admin/users/${accountId}`, { token: support });
  assert.equal(user.status, 200);
  assert.equal(user.body.name, 'Aziz');
  assert.match(user.body.phone, /\*{5}/);
  assert.equal((await call(gateway, `/v1/admin/users/${accountId}/block`, { method: 'POST', token: support, body: { reason: 'test' } })).status, 403);
});

test('notification inbox through the gateway (Operations)', async () => {
  const { access, accountId } = await customerToken();
  const support = await staffToken('SUPPORT_MANAGER');
  const text = { title: { uz: 'Javob', ru: 'Ответ', en: 'Reply' }, body: { uz: 'Murojaatingizga javob berdik', ru: 'Мы ответили на обращение', en: 'We answered your request' } };
  const sent = await call(gateway, '/v1/admin/notifications', { method: 'POST', token: support, body: { audience: 'account', account_id: accountId, purpose: 'service', channel: 'inbox', ...text } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const inbox = await call(gateway, '/v1/me/notifications', { token: access, headers: { 'Accept-Language': 'ru' } });
  assert.equal(inbox.status, 200);
  assert.equal(inbox.body.items[0].title, 'Ответ');
  assert.equal((await call(gateway, `/v1/me/notifications/${sent.body.id}/read`, { method: 'POST', token: access })).status, 204);
});

test('operations: content, waitlist, tickets and admin queues through the gateway', async () => {
  const card = await call(gateway, '/v1/content/device_card', { headers: { 'Accept-Language': 'uz' } });
  assert.equal(card.status, 200);
  assert.equal(card.body.content.title, 'Aqlli aerogril');
  assert.equal((await call(gateway, '/v1/me/waitlist')).status, 401);
  const { access } = await customerToken();
  const joined = await call(gateway, '/v1/me/waitlist', { method: 'PUT', token: access, body: {
    name: 'Aziz', phone: '901234567', city: 'Toshkent', channels: ['telegram'], device_launch_consent: true, text_version: card.body.content.consent.text_version } });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.equal(joined.body.joined, true);
  const t = await call(gateway, '/v1/me/tickets', { method: 'POST', token: access, body: { type: 'app', subject: 'Ilova sekin', message: 'Katalog sekin ochiladi' } });
  assert.equal(t.status, 201);
  const support = await staffToken('SUPPORT_MANAGER');
  assert.equal((await call(gateway, `/v1/admin/tickets/${t.body.id}`, { token: support })).status, 200);
  assert.equal((await call(gateway, '/v1/admin/waitlist/stats', { token: support })).status, 403);
  assert.equal((await call(gateway, '/internal/v1/notifications/dispatch', { method: 'POST', body: {} })).status, 404, 'internal routes are not public');
});

test('ai: customer scan through Kitchen and AI Core; staff config and usage; internal AI routes not public', async () => {
  const image = Buffer.from('a photo of rice, carrots and onions'.repeat(4)).toString('base64');
  assert.equal((await call(gateway, '/v1/scans', { method: 'POST', body: { image_base64: image } })).status, 401);
  const { access } = await customerToken();
  const key = randomUUID();
  const scan = await call(gateway, '/v1/scans', { method: 'POST', token: access, body: { image_base64: image }, headers: { 'Idempotency-Key': key } });
  assert.equal(scan.status, 200, JSON.stringify(scan.body));
  assert.equal(scan.body.status, 'ok');
  assert.ok(scan.body.products.length > 0 && scan.body.products.every((p: any) => p.id && p.name && p.confidence > 0));
  const again = await call(gateway, '/v1/scans', { method: 'POST', token: access, body: { image_base64: image }, headers: { 'Idempotency-Key': key } });
  assert.deepEqual(again.body.products, scan.body.products);

  const manager = await staffToken('AI_MANAGER');
  const configs = await call(gateway, '/v1/admin/ai/configs', { token: manager });
  assert.equal(configs.status, 200, JSON.stringify(configs.body));
  assert.deepEqual(configs.body.items.map((i: any) => i.feature).sort(), ['cooking.step', 'scan.products']);
  const usage = await call(gateway, '/v1/admin/ai/usage?group_by=feature', { token: manager });
  assert.equal(usage.status, 200);
  assert.ok(usage.body.items.find((i: any) => i.key === 'scan.products').calls >= 1);
  assert.equal((await call(gateway, '/v1/admin/ai/configs', { token: access })).status, 401, 'a customer token is not a staff token');
  assert.equal((await call(gateway, '/v1/admin/ai/configs', { token: await staffToken('SUPPORT_MANAGER') })).status, 403);
  assert.equal((await call(gateway, '/internal/v1/vision/products', { method: 'POST', body: {} })).status, 404);
});

test('cooking session through the gateway, owner only', async () => {
  const { access } = await customerToken();
  const plov = (await call(gateway, '/v1/recipes/plov')).body;
  const id = randomUUID();
  const s = await call(gateway, '/v1/me/cooking-sessions', { method: 'POST', token: access, body: { session_id: id, recipe_id: plov.id } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  const a = await call(gateway, `/v1/me/cooking-sessions/${id}/actions`, { method: 'POST', token: access, body: { action_id: randomUUID(), base_version: 1, type: 'advance' } });
  assert.equal(a.body.session.current_step, 2);
  const other = await customerToken();
  assert.equal((await call(gateway, `/v1/me/cooking-sessions/${id}`, { token: other.access })).status, 404);
  assert.equal((await call(gateway, `/v1/me/cooking-sessions/${id}`)).status, 401);
});

test('live: ticket through the gateway, then voice over WebSocket moves the step via AI Core and Kitchen', async () => {
  const { access } = await customerToken();
  const plov = (await call(gateway, '/v1/recipes/plov')).body;
  const id = randomUUID();
  await call(gateway, '/v1/me/cooking-sessions', { method: 'POST', token: access, body: { session_id: id, recipe_id: plov.id } });
  assert.equal((await call(gateway, '/v1/live/tickets', { method: 'POST', body: { session_id: id } })).status, 401);
  const other = await customerToken();
  assert.equal((await call(gateway, '/v1/live/tickets', { method: 'POST', token: other.access, body: { session_id: id } })).status, 404);
  const t = await call(gateway, '/v1/live/tickets', { method: 'POST', token: access, body: { session_id: id }, headers: { 'Accept-Language': 'en' } });
  assert.equal(t.status, 201, JSON.stringify(t.body));

  const ws = new WebSocket(`${live.replace('http', 'ws')}/v1/live/ws?ticket=${t.body.ticket}`);
  const inbox: any[] = [];
  const waiters: ((m: any) => void)[] = [];
  ws.onmessage = e => { const m = JSON.parse(String(e.data)); const w = waiters.shift(); w ? w(m) : inbox.push(m); };
  const next = () => new Promise<any>((ok, bad) => { const m = inbox.shift(); if (m) ok(m); else { waiters.push(ok); setTimeout(() => bad(new Error('no message')), 10000); } });
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  try {
    const snap = await next();
    assert.equal(snap.type, 'snapshot');
    assert.equal(snap.session.current_step, 1);
    ws.send(JSON.stringify({ type: 'utterance', request_id: 'e2e-' + randomUUID(), text: 'Done, next step' }));
    const moved = await next();
    assert.equal(moved.type, 'suggestion', JSON.stringify(moved));
    assert.equal(moved.applied, true);
    assert.equal(moved.session.current_step, 2);
    ws.send(JSON.stringify({ type: 'utterance', request_id: 'e2e-' + randomUUID(), text: 'Is pink chicken fine?' }));
    const unsafe = await next();
    assert.equal(unsafe.status, 'clarify');
    assert.equal(unsafe.reason, 'unsafe_advice');
    assert.equal(unsafe.applied, false);
  } finally {
    ws.close();
  }
  const after = await call(gateway, `/v1/me/cooking-sessions/${id}`, { token: access });
  assert.equal(after.body.current_step, 2);
  const reuse = await fetch(`${live}/v1/live/ws?ticket=${t.body.ticket}`);
  assert.equal(reuse.status, 401, 'a ticket opens one stream');
});

test('live camera with our own model: staff publish it, a frame reaches the model with the image, the cook confirms', async () => {
  const eng = await staffToken('AI_ENGINEER'), mgr = await staffToken('AI_MANAGER');
  const before = (await call(gateway, '/v1/admin/ai/configs/cooking.step', { token: eng })).body;
  const published = before.versions.find((v: any) => v.status === 'published');
  const base = (before.versions.find((v: any) => v.status === 'draft') ?? published).version;
  const draft = await call(gateway, '/v1/admin/ai/configs/cooking.step/draft', { method: 'PUT', token: eng, body: {
    provider: 'local', model: 'gemma3:12b', fallback: { provider: 'mock', model: 'mock-step-1' }, prompt: published.prompt,
    params: { timeout_seconds: 5, max_output_tokens: 200 }, pricing: published.pricing, base_version: base } });
  assert.equal(draft.status, 200, JSON.stringify(draft.body));
  const v = draft.body.version;
  const run = await call(gateway, `/v1/admin/ai/configs/cooking.step/versions/${v}/evaluations`, { method: 'POST', token: eng, body: {} });
  assert.equal(run.body.passed, true, JSON.stringify(run.body.failures));
  assert.ok(Object.values(run.body.results).every((r: any) => r.by_fallback === 0), 'the reference run reached our model');
  assert.equal((await call(gateway, `/v1/admin/ai/configs/cooking.step/versions/${v}/publish`, { method: 'POST', token: mgr, body: {} })).status, 200);
  try {
    const { access } = await customerToken();
    const plov = (await call(gateway, '/v1/recipes/plov')).body;
    const id = randomUUID();
    await call(gateway, '/v1/me/cooking-sessions', { method: 'POST', token: access, body: { session_id: id, recipe_id: plov.id } });
    const t = await call(gateway, '/v1/live/tickets', { method: 'POST', token: access, body: { session_id: id } });
    const ws = new WebSocket(`${live.replace('http', 'ws')}/v1/live/ws?ticket=${t.body.ticket}&lang=uz`);
    const inbox: any[] = [];
    const waiters: ((m: any) => void)[] = [];
    ws.onmessage = e => { const m = JSON.parse(String(e.data)); const w = waiters.shift(); w ? w(m) : inbox.push(m); };
    const next = () => new Promise<any>((ok, bad) => { const m = inbox.shift(); if (m) ok(m); else { waiters.push(ok); setTimeout(() => bad(new Error('no message')), 10000); } });
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    try {
      const snap = await next();
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]).toString('base64');
      model.requests.length = 0;
      ws.send(JSON.stringify({ type: 'frame', request_id: 'cam-' + randomUUID(), image_base64: jpeg }));
      const seen = await next();
      assert.equal(seen.type, 'suggestion', JSON.stringify(seen));
      assert.equal(seen.source.provider, 'local', JSON.stringify(seen.source));
      assert.equal(seen.source.fallback_used, false);
      assert.equal(seen.suggestion.action, 'advance');
      assert.equal(seen.applied, false, 'the camera never moves the step by itself');
      assert.equal(seen.requires_confirmation, true);
      const sent = model.requests.at(-1);
      assert.equal(sent.model, 'gemma3:12b');
      assert.ok(sent.messages[1].content.some((p: any) => p.type === 'image_url' && p.image_url.url === `data:image/jpeg;base64,${jpeg}`), 'the frame reached the model');
      assert.match(sent.messages[0].content, /Uzbek/);
      // The cook taps "confirm": a normal advance action.
      ws.send(JSON.stringify({ type: 'action', action_id: randomUUID(), base_version: snap.session.version, action: { type: 'advance' } }));
      const done = await next();
      assert.equal(done.type, 'action_result', JSON.stringify(done));
      assert.equal(done.session.current_step, 2);
    } finally {
      ws.close();
    }
  } finally {
    // Back to the configuration the other tests expect (a rollback needs no new evaluation).
    await call(gateway, `/v1/admin/ai/configs/cooking.step/versions/${published.version}/publish`, { method: 'POST', token: mgr, body: {} });
  }
});

test('CORS for the Core Admin origin only', async () => {
  const ok = await fetch(gateway + '/v1/admin/recipes', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.match(ok.headers.get('access-control-allow-headers') ?? '', /Authorization/);
  const bad = await fetch(gateway + '/v1/admin/recipes', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('rate limit per client IP in Redis, with Retry-After; Redis down fails open', async () => {
  const strict = await start('gateway', { ...gatewayEnv(), RATE_LIMIT_IP_PER_MINUTE: '3' });
  await wait(300); // let the Redis client connect
  const statuses: number[] = [];
  let limited: Awaited<ReturnType<typeof call>> | undefined;
  for (let i = 0; i < 5; i++) {
    const r = await call(strict, '/v1/catalog/categories', { headers: { 'Accept-Language': 'uz' } });
    statuses.push(r.status);
    if (r.status === 429) limited = r;
  }
  assert.ok(statuses.includes(429), statuses.join(','));
  assert.equal(limited!.body.error.code, 'RATE_LIMITED');
  assert.equal(limited!.body.error.retryable, true);
  assert.equal(Number(limited!.headers.get('retry-after')), limited!.body.error.details.retry_after_seconds);
  assert.match(limited!.body.error.message, /Soʻrovlar/);

  const noRedis = await start('gateway', { ...gatewayEnv(), REDIS_URL: 'redis://127.0.0.1:1', RATE_LIMIT_IP_PER_MINUTE: '1' });
  for (let i = 0; i < 3; i++) assert.equal((await call(noRedis, '/v1/catalog/categories')).status, 200);
});

test('upstream down: 503 retryable', async () => {
  const lonely = await start('gateway', { ...gatewayEnv(), KITCHEN_URL: 'http://127.0.0.1:9' });
  const r = await call(lonely, '/v1/recipes');
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'SERVICE_UNAVAILABLE');
  assert.equal(r.body.error.retryable, true);
});
