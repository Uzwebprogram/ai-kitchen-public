import net from 'node:net';
// Kitchen against real PostgreSQL with the demo catalog seeded (npm run migrate && npm run seed).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';
/** A port the OS says is free right now (a fixed random range can hit an ephemeral port already in use). */
const freePort = () => new Promise<string>(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(String(p))); }); });

const TOKEN = randomUUID() + randomUUID();
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const db = new pg.Pool();
let child: ReturnType<typeof spawn>;

// A stand-in for AI Core: records what Kitchen sends and answers like the real service.
const QUOTA_ACCOUNT = randomUUID();
const aiCalls: any[] = [];
const ai = http.createServer(async (req, res) => {
  let raw = '';
  for await (const part of req) raw += part;
  const body = JSON.parse(raw);
  aiCalls.push({ token: req.headers['x-internal-token'], body });
  const reply = (status: number, b: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(b));
  if (body.account_id === QUOTA_ACCOUNT)
    return reply(429, { error: { code: 'QUOTA_EXCEEDED', message: 'x', details: { feature: 'scan.products', limit: 10, used: 10, period: '2026-11', allowed_mode: 'manual' }, retryable: false } });
  reply(200, { call_id: body.call_id, feature: 'scan.products', status: 'ok', reason: null,
    observation: { type: 'products', candidates: [{ slug: 'rice', confidence: 0.93 }, { slug: 'carrot', confidence: 0.8 }, { slug: 'unicorn', confidence: 0.9 }], confidence: 0.93 } });
});

before(async () => {
  await new Promise<void>(ok => ai.listen(0, '127.0.0.1', ok));
  const aiUrl = `http://127.0.0.1:${(ai.address() as { port: number }).port}`;
  child = spawn(process.execPath, ['src/server.ts'], { env: { ...process.env, PORT: port, INTERNAL_TOKEN: TOKEN, AI_URL: aiUrl }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await wait(100); } }
});
after(async () => { child.kill(); ai.close(); await db.end(); });

type Opts = { lang?: string; account?: string; staff?: [string, string]; method?: string; body?: unknown; token?: string | null; key?: string };
async function call(path: string, o: Opts = {}) {
  const headers: Record<string, string> = { 'Accept-Language': o.lang ?? 'uz' };
  if (o.token !== null) headers['X-Internal-Token'] = o.token ?? TOKEN;
  if (o.account) headers['X-Account-Id'] = o.account;
  if (o.staff) { headers['X-Staff-Id'] = o.staff[0]; headers['X-Staff-Roles'] = o.staff[1]; }
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  if (o.key) headers['Idempotency-Key'] = o.key;
  const r = await fetch(base + path, { method: o.method ?? 'GET', headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}

test('rejects calls that did not come through the gateway', async () => {
  const r = await call('/v1/recipes', { token: null });
  assert.equal(r.status, 401);
  assert.equal(r.body.error.code, 'AUTH_REQUIRED');
  assert.equal((await call('/v1/recipes', { token: 'x'.repeat(64) })).status, 401);
});

test('categories and products are localised', async () => {
  const uz = await call('/v1/catalog/categories');
  const ru = await call('/v1/catalog/categories', { lang: 'ru-RU,ru;q=0.9' });
  assert.equal(uz.body.items[0].slug, 'plov');
  assert.equal(uz.body.items[0].name, 'Palovlar');
  assert.equal(ru.body.items[0].name, 'Пловы');
  assert.equal(ru.headers.get('content-language'), 'ru');
  assert.ok(uz.body.items.every((c: any) => c.recipe_count >= 0));
  const products = await call('/v1/catalog/products', { lang: 'en' });
  const salt = products.body.items.find((p: any) => p.slug === 'salt');
  assert.equal(salt.name, 'Salt');
  assert.equal(salt.pantry_staple, true);
});

test('recipe list: filters, search in any language, cursor paging', async () => {
  const all = await call('/v1/recipes?limit=50');
  assert.ok(all.body.items.length >= 8);
  assert.equal(all.body.next_cursor, null);
  const first = all.body.items[0];
  for (const k of ['id', 'slug', 'name', 'category', 'cuisine', 'minutes', 'level', 'level_label', 'kcal', 'servings', 'image', 'allergens']) assert.ok(k in first, k);
  assert.equal('is_favorite' in first, false, 'anonymous callers get no is_favorite');

  const dough = await call('/v1/recipes?category=dough');
  assert.deepEqual(dough.body.items.map((r: any) => r.slug).sort(), ['lagman', 'manti', 'somsa']);
  const quick = await call('/v1/recipes?max_minutes=30');
  assert.ok(quick.body.items.every((r: any) => r.minutes <= 30) && quick.body.items.length >= 3);
  const noGluten = await call('/v1/recipes?exclude_allergens=gluten');
  assert.ok(noGluten.body.items.every((r: any) => !r.allergens.some((a: any) => a.code === 'gluten')));
  const ruSearch = await call('/v1/recipes?q=' + encodeURIComponent('плов'), { lang: 'ru' });
  assert.deepEqual(ruSearch.body.items.map((r: any) => r.name), ['Ташкентский плов']);
  const intl = await call('/v1/recipes?cuisine=int&level=easy');
  assert.ok(intl.body.items.every((r: any) => r.cuisine === 'int' && r.level === 'easy'));

  const page1 = await call('/v1/recipes?limit=3');
  assert.equal(page1.body.items.length, 3);
  assert.ok(page1.body.next_cursor);
  const page2 = await call('/v1/recipes?limit=3&cursor=' + page1.body.next_cursor);
  assert.equal(new Set([...page1.body.items, ...page2.body.items].map((r: any) => r.id)).size, 6);

  for (const bad of ['?limit=0', '?limit=500', '?cuisine=fr', '?level=extreme', '?cursor=@@', '?max_minutes=-1']) {
    const r = await call('/v1/recipes' + bad);
    assert.equal(r.status, 400, bad);
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
    assert.equal(r.body.error.retryable, false);
  }
});

test('recipe detail by slug or id, localised ingredients, units and steps', async () => {
  const en = await call('/v1/recipes/plov', { lang: 'en' });
  assert.equal(en.status, 200);
  assert.equal(en.body.name, 'Tashkent plov');
  assert.equal(en.body.level_label, 'Medium');
  assert.equal(en.body.ingredients[0].name, 'Rice (devzira)');
  assert.equal(en.body.ingredients[0].unit_label, 'g');
  assert.equal(en.body.ingredients[0].product.slug, 'rice');
  const salt = en.body.ingredients.find((i: any) => i.unit === 'to_taste');
  assert.equal(salt.quantity, null);
  assert.equal(salt.unit_label, 'to taste');
  assert.equal(en.body.steps.length, 6);
  assert.equal(en.body.steps[0].timer_seconds, 1800);
  const ru = await call(`/v1/recipes/${en.body.id}`, { lang: 'ru' });
  assert.equal(ru.body.steps[1].title, 'Разогрейте масло');
  assert.equal(ru.body.ingredients[3].unit_label, 'шт.');
  assert.equal((await call('/v1/recipes/no-such-dish')).status, 404);
});

test('match by products: plov first, staples ignored, missing listed', async () => {
  const r = await call('/v1/recipes/match', { method: 'POST', body: { product_slugs: ['rice', 'beef', 'carrot', 'onion'] }, lang: 'en' });
  assert.equal(r.status, 200);
  const top = r.body.items[0];
  assert.equal(top.recipe.slug, 'plov');
  assert.equal(top.have_count, 4);
  assert.equal(top.total_count, 5, 'oil, cumin, salt are staples');
  assert.deepEqual(top.missing, ['Garlic']);
  assert.ok(r.body.items.every((m: any) => m.have_count >= 1));
  assert.equal((await call('/v1/recipes/match', { method: 'POST', body: { product_slugs: [] } })).status, 400);
  assert.equal((await call('/v1/recipes/match', { method: 'POST', body: { product_slugs: ['ok'], x: 1 } })).status, 400);
});

test('favorites need an account and are per account', async () => {
  const me = randomUUID(), other = randomUUID();
  const plov = (await call('/v1/recipes/plov')).body;
  assert.equal((await call('/v1/me/favorites')).body.error.code, 'AUTH_REQUIRED');
  assert.equal((await call(`/v1/me/favorites/${plov.id}`, { method: 'PUT', account: me })).status, 204);
  assert.equal((await call(`/v1/me/favorites/${plov.id}`, { method: 'PUT', account: me })).status, 204, 'PUT is idempotent');
  const list = await call('/v1/me/favorites', { account: me, lang: 'ru' });
  assert.deepEqual(list.body.items.map((r: any) => r.name), ['Ташкентский плов']);
  assert.equal(list.body.items[0].is_favorite, true);
  assert.equal((await call('/v1/recipes/plov', { account: me })).body.is_favorite, true);
  assert.equal((await call('/v1/recipes/plov', { account: other })).body.is_favorite, false);
  assert.deepEqual((await call('/v1/me/favorites', { account: other })).body.items, []);
  assert.equal((await call(`/v1/me/favorites/${randomUUID()}`, { method: 'PUT', account: me })).status, 404);
  assert.equal((await call(`/v1/me/favorites/${plov.id}`, { method: 'DELETE', account: me })).status, 204);
  assert.deepEqual((await call('/v1/me/favorites', { account: me })).body.items, []);
});

test('admin: roles decide who sees drafts and who publishes; publishing is audited', async () => {
  const staff = randomUUID();
  const somsa = (await call('/v1/recipes/somsa')).body;
  assert.equal((await call('/v1/admin/recipes')).status, 401);
  assert.equal((await call('/v1/admin/recipes', { staff: [staff, 'ANALYST'] })).status, 403);
  assert.equal((await call('/v1/admin/recipes', { staff: [staff, 'CONTENT_MANAGER'] })).status, 200);
  const denied = await call(`/v1/admin/recipes/${somsa.id}`, { method: 'PATCH', staff: [staff, 'CONTENT_MANAGER'], body: { published: false } });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');

  const hidden = await call(`/v1/admin/recipes/${somsa.id}`, { method: 'PATCH', staff: [staff, 'ADMIN'], body: { published: false }, lang: 'ru' });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.body.published, false);
  assert.equal((await call('/v1/recipes/somsa')).status, 404, 'hidden from customers');
  assert.ok(!(await call('/v1/recipes?limit=50')).body.items.some((r: any) => r.slug === 'somsa'));
  const drafts = await call('/v1/admin/recipes?limit=50', { staff: [staff, 'SUPER_ADMIN'] });
  assert.equal(drafts.body.items.find((r: any) => r.slug === 'somsa').published, false);

  assert.equal((await call(`/v1/admin/recipes/${somsa.id}`, { method: 'PATCH', staff: [staff, 'ADMIN'], body: { published: true } })).body.published, true);
  const audit = await db.query('SELECT action, actor_id FROM kitchen.audit_log WHERE object_id = $1 ORDER BY at', [somsa.id]);
  assert.deepEqual(audit.rows.slice(-2).map(r => r.action), ['recipe.unpublish', 'recipe.publish']);
  assert.equal(audit.rows.at(-1).actor_id, staff);
  assert.equal((await call(`/v1/admin/recipes/${somsa.id}`, { method: 'PATCH', staff: [staff, 'ADMIN'], body: { published: 'yes' } })).status, 400);
});

test('scan: AI Core gets the vocabulary without staples; slugs come back as catalog products with recipes', async () => {
  const account = randomUUID();
  const image = Buffer.from('fake photo bytes '.repeat(8)).toString('base64');
  assert.equal((await call('/v1/scans', { method: 'POST', body: { image_base64: image } })).status, 401);
  assert.equal((await call('/v1/scans', { method: 'POST', account, body: { image: 'x' } })).body.error.details.field, 'image_base64');

  const r = await call('/v1/scans', { method: 'POST', account, lang: 'en', key: 'scan-key-0001', body: { image_base64: image } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'ok');
  assert.deepEqual(r.body.products.map((p: any) => [p.slug, p.confidence]), [['rice', 0.93], ['carrot', 0.8]]);
  assert.equal(r.body.products[0].name, 'Rice');
  assert.equal(r.body.recipes[0].recipe.slug, 'plov');

  const sent = aiCalls.at(-1);
  assert.equal(sent.token, TOKEN);
  assert.equal(sent.body.account_id, account);
  assert.equal(sent.body.lang, 'en');
  assert.ok(sent.body.vocabulary.some((v: any) => v.slug === 'rice'));
  assert.ok(!sent.body.vocabulary.some((v: any) => v.slug === 'salt'), 'pantry staples are not sent');

  // The same Idempotency-Key gives the same AI call id; another account with the same key does not.
  await call('/v1/scans', { method: 'POST', account, key: 'scan-key-0001', body: { image_base64: image } });
  assert.equal(aiCalls.at(-1).body.call_id, r.body.scan_id);
  await call('/v1/scans', { method: 'POST', account: randomUUID(), key: 'scan-key-0001', body: { image_base64: image } });
  assert.notEqual(aiCalls.at(-1).body.call_id, r.body.scan_id);

  const q = await call('/v1/scans', { method: 'POST', account: QUOTA_ACCOUNT, body: { image_base64: image } });
  assert.equal(q.status, 429);
  assert.equal(q.body.error.code, 'QUOTA_EXCEEDED');
  assert.equal(q.body.error.details.allowed_mode, 'manual');
});

test('cooking session: start, advance once per action id, version conflicts, assistant limits, timers, middle start, finish', async () => {
  const account = randomUUID();
  const plov = (await call('/v1/recipes/plov')).body;
  const sessionId = randomUUID();
  const create = (body: unknown, who = account) => call('/v1/me/cooking-sessions', { method: 'POST', account: who, lang: 'en', body });
  assert.equal((await call('/v1/me/cooking-sessions', { method: 'POST', body: { session_id: sessionId, recipe_id: plov.id } })).status, 401);

  const s1 = await create({ session_id: sessionId, recipe_id: plov.id, products: ['rice', 'carrot'] });
  assert.equal(s1.status, 201, JSON.stringify(s1.body));
  assert.equal(s1.body.start_mode, 'beginning');
  assert.equal(s1.body.current_step, 1);
  assert.equal(s1.body.version, 1);
  assert.equal(s1.body.steps.length, plov.steps.length);
  assert.equal(s1.body.recipe.name, 'Tashkent plov');
  const retry = await create({ session_id: sessionId, recipe_id: plov.id });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, sessionId);
  assert.equal((await create({ session_id: sessionId, recipe_id: plov.id }, randomUUID())).status, 400, 'someone else cannot take the id');

  const act = (body: Record<string, unknown>, who = account) => call(`/v1/me/cooking-sessions/${sessionId}/actions`, { method: 'POST', account: who, body: { action_id: randomUUID(), ...body } });
  const advanceId = randomUUID();
  const a = await act({ action_id: advanceId, base_version: 1, type: 'advance' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.applied, true);
  assert.equal(a.body.session.current_step, 2);
  assert.deepEqual(a.body.session.completed_steps, [1]);
  // The same action again (a retry, or a second device that saw it) is not applied twice.
  const again = await act({ action_id: advanceId, base_version: 1, type: 'advance' });
  assert.equal(again.body.applied, false);
  assert.equal(again.body.session.current_step, 2);
  assert.equal(again.body.session.version, 2);
  // A device that still has version 1 gets the confirmed state back.
  const stale = await act({ base_version: 1, type: 'advance' });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'VERSION_CONFLICT');
  assert.equal(stale.body.error.details.session.current_step, 2);

  // The assistant may only move to the next step it names, and may not jump.
  assert.equal((await act({ base_version: 2, type: 'advance', source: 'assistant', step: 2 })).body.error.details.field, 'step');
  assert.equal((await act({ base_version: 2, type: 'go_to', source: 'assistant', step: 1 })).body.error.details.field, 'type');
  const byAssistant = await act({ base_version: 2, type: 'advance', source: 'assistant', step: 3 });
  assert.equal(byAssistant.body.session.current_step, 3);

  const timer = await act({ base_version: 3, type: 'start_timer', seconds: 1, label: 'Zirvak' });
  assert.equal(timer.status, 200, JSON.stringify(timer.body));
  assert.equal(timer.body.session.timers[0].status, 'running');
  await wait(1300);
  const later = await call(`/v1/me/cooking-sessions/${sessionId}`, { account });
  assert.equal(later.body.timers[0].status, 'expired', 'an expired timer is visible on return');
  assert.equal(later.body.timers[0].remaining_seconds, 0);
  assert.equal((await call(`/v1/me/cooking-sessions/${sessionId}`, { account: randomUUID() })).status, 404);

  assert.equal((await act({ base_version: 4, type: 'pause' })).body.session.status, 'paused');
  assert.equal((await act({ base_version: 5, type: 'advance' })).body.error.code, 'SESSION_CLOSED');
  await act({ base_version: 5, type: 'resume' });
  const done = await act({ base_version: 6, type: 'finish' });
  assert.equal(done.body.session.status, 'completed');
  assert.deepEqual(done.body.session.completed_steps, plov.steps.map((s: any) => s.position));
  const event = await db.query("SELECT payload FROM kitchen.outbox WHERE type = 'CookingSessionCompleted' AND aggregate_id = $1", [sessionId]);
  assert.equal(event.rowCount, 1);
  assert.equal(event.rows[0].payload.account_id, account);
  assert.equal((await act({ base_version: 7, type: 'back' })).body.error.code, 'SESSION_CLOSED');

  // Start in the middle, then correct a wrong guess without resetting the session.
  const mid = await create({ session_id: randomUUID(), recipe_id: plov.id, start_step: 3 });
  assert.equal(mid.body.start_mode, 'middle');
  assert.deepEqual(mid.body.completed_steps, [1, 2]);
  const fix = await call(`/v1/me/cooking-sessions/${mid.body.id}/actions`, { method: 'POST', account, body: { action_id: randomUUID(), base_version: 1, type: 'go_to', step: 2 } });
  assert.equal(fix.body.session.current_step, 2);
  assert.deepEqual(fix.body.session.completed_steps, [1]);
  assert.equal((await create({ session_id: randomUUID(), recipe_id: plov.id, start_step: 99 })).body.error.details.field, 'start_step');

  const active = await call('/v1/me/cooking-sessions?status=active', { account });
  assert.deepEqual(active.body.items.map((s: any) => s.id), [mid.body.id]);
});

test('food diary: completed sessions by Tashkent day with per-serving nutrition, empty days kept', async () => {
  const account = randomUUID();
  const lagman = (await call('/v1/recipes/lagman', { lang: 'en' })).body;
  assert.deepEqual(lagman.nutrition, { kcal: 520, protein_g: 25, carbs_g: 62, fat_g: 19 });
  const sessionId = randomUUID();
  assert.equal((await call('/v1/me/cooking-sessions', { method: 'POST', account, body: { session_id: sessionId, recipe_id: lagman.id } })).status, 201);
  const fin = await call(`/v1/me/cooking-sessions/${sessionId}/actions`, { method: 'POST', account, body: { action_id: randomUUID(), base_version: 1, type: 'finish' } });
  assert.equal(fin.status, 200, JSON.stringify(fin.body));
  // An abandoned session is not food that was eaten.
  const other = randomUUID();
  await call('/v1/me/cooking-sessions', { method: 'POST', account, body: { session_id: other, recipe_id: lagman.id } });
  await call(`/v1/me/cooking-sessions/${other}/actions`, { method: 'POST', account, body: { action_id: randomUUID(), base_version: 1, type: 'abandon' } });

  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const d = await call('/v1/me/nutrition', { account, lang: 'en' });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.days.length, 14);
  assert.equal(d.body.to, today);
  const day = d.body.days.at(-1);
  assert.equal(day.date, today);
  assert.equal(day.dishes.length, 1);
  assert.equal(day.dishes[0].recipe.name, lagman.name);
  assert.deepEqual(day.totals, { kcal: 520, protein_g: 25, carbs_g: 62, fat_g: 19 });
  assert.ok(d.body.days.slice(0, -1).every((x: { dishes: unknown[] }) => x.dishes.length === 0));

  const one = await call(`/v1/me/nutrition?from=${today}&to=${today}`, { account });
  assert.equal(one.body.days.length, 1);
  assert.equal((await call('/v1/me/nutrition', { account: randomUUID() })).body.days.every((x: { dishes: unknown[] }) => !x.dishes.length), true, 'per account');
  assert.equal((await call('/v1/me/nutrition')).status, 401);
  assert.equal((await call('/v1/me/nutrition?from=2026-02-30', { account })).status, 400);
  assert.equal((await call('/v1/me/nutrition?from=2026-01-01&to=2026-12-31', { account })).status, 400);
  assert.equal((await call('/v1/me/nutrition?from=2026-11-20&to=2026-11-10', { account })).status, 400);
});
