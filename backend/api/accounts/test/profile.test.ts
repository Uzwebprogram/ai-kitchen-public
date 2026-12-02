// Customer profile and the Core Admin users list, on real PostgreSQL and Keycloak (for blocked sign-in).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { client, INTERNAL_TOKEN, phone, startService, wait } from './helpers.ts';

let service: Awaited<ReturnType<typeof startService>>;
let post: ReturnType<typeof client>;
const db = new pg.Pool();
const device = randomUUID();
const STAFF = randomUUID();

before(async () => { service = await startService(); post = client(service.url); });
after(async () => { service.stop(); await db.end(); });

async function call(method: string, path: string, opts: { account?: string; roles?: string; body?: unknown; token?: string; lang?: string } = {}) {
  const headers: Record<string, string> = { 'X-Internal-Token': opts.token ?? INTERNAL_TOKEN };
  if (opts.account) headers['X-Account-Id'] = opts.account;
  if (opts.roles !== undefined) { headers['X-Staff-Id'] = STAFF; headers['X-Staff-Roles'] = opts.roles; }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.lang) headers['Accept-Language'] = opts.lang;
  const r = await fetch(service.url + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}

async function signUp(): Promise<{ account_id: string; refresh_token: string; phone: string }> {
  const mobile = phone();
  const id = (await post('/v1/auth/otp', { phone: mobile, purpose: 'login' })).body.challenge_id;
  const s = (await post('/v1/auth/otp/verify', { challenge_id: id, code: '012345', device_id: device })).body;
  return { ...s, phone: mobile };
}

async function account(name?: string): Promise<{ id: string; phone: string }> {
  const id = randomUUID();
  const mobile = phone();
  await db.query('INSERT INTO accounts.account (id, phone, display_name) VALUES ($1, $2, $3)', [id, mobile, name ?? null]);
  return { id, phone: mobile };
}

test('Profile: read, patch, codes, version conflict', async () => {
  const me = await account();
  assert.equal((await call('GET', '/v1/me/profile', { account: me.id, token: 'x'.repeat(40) })).status, 401);
  assert.equal((await call('GET', '/v1/me/profile')).status, 401);
  let r = await call('GET', '/v1/me/profile', { account: me.id });
  assert.equal(r.status, 200);
  assert.deepEqual({ ...r.body, created_at: undefined, updated_at: undefined }, {
    account_id: me.id, phone: me.phone, name: null, experience: 'mid', goals: [], diet: [], allergies: [], version: 0, created_at: undefined, updated_at: undefined,
  });

  r = await call('PATCH', '/v1/me/profile', { account: me.id, body: { name: '  Saida   Karimova ', allergies: ['nuts', 'milk', 'nuts'], goals: ['quick'], base_version: 0 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Saida Karimova');
  assert.deepEqual(r.body.allergies, ['milk', 'nuts']);
  assert.equal(r.body.version, 1);

  r = await call('PATCH', '/v1/me/profile', { account: me.id, body: { experience: 'pro', base_version: 0 }, lang: 'ru' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'VERSION_CONFLICT');
  assert.equal(r.body.error.details.current_version, 1);
  assert.equal(r.body.error.details.profile.name, 'Saida Karimova');
  assert.match(r.body.error.message, /Профиль/);
  assert.equal(r.headers.get('content-language'), 'ru');

  for (const body of [{ allergies: ['seafood'] }, { experience: 'chef' }, { name: '' }, { name: 'x'.repeat(61) }, { phone: '+998900000000' }, { goals: 'quick' }]) {
    r = await call('PATCH', '/v1/me/profile', { account: me.id, body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
    assert.ok(r.body.error.details.field);
  }
  r = await call('PATCH', '/v1/me/profile', { account: me.id, body: { name: null, diet: [] } });
  assert.equal(r.body.name, null);
  assert.equal(r.body.version, 2);
  assert.equal((await call('GET', '/v1/me/profile', { account: randomUUID() })).status, 404);
});

test('Admin users: roles, masking, search, paging', async () => {
  const tag = randomUUID().slice(0, 8);
  const people = [await account(`Ali ${tag}`), await account(`Vali ${tag}`), await account(`Gani ${tag}`)];
  assert.equal((await call('GET', '/v1/admin/users', { roles: 'AI_ENGINEER' })).status, 403);
  assert.equal((await call('GET', '/v1/admin/users', {})).status, 401);

  let r = await call('GET', `/v1/admin/users?q=${tag}&limit=2`, { roles: 'SUPPORT_MANAGER' });
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 3);
  assert.equal(r.body.items.length, 2);
  assert.match(r.body.items[0].phone, /^\+99890\*{5}\d{2}$/, 'masked without users.pii');
  assert.equal(r.body.items[0].name, `Gani ${tag}`, 'newest first');
  const next = await call('GET', `/v1/admin/users?q=${tag}&limit=2&cursor=${r.body.next_cursor}`, { roles: 'SUPPORT_MANAGER' });
  assert.deepEqual(next.body.items.map((i: any) => i.name), [`Ali ${tag}`]);
  assert.equal(next.body.next_cursor, null);

  // A partial number finds nobody without users.pii; the full number does.
  assert.equal((await call('GET', `/v1/admin/users?q=${people[1].phone.slice(-6)}`, { roles: 'SUPPORT_MANAGER' })).body.items.length, 0);
  r = await call('GET', `/v1/admin/users?q=${encodeURIComponent(people[1].phone)}`, { roles: 'SUPPORT_MANAGER' });
  assert.deepEqual(r.body.items.map((i: any) => i.account_id), [people[1].id]);
  r = await call('GET', `/v1/admin/users?q=${people[1].phone.slice(-7)}`, { roles: 'ADMIN' });
  assert.equal(r.body.items[0].phone, people[1].phone, 'ADMIN sees the number');

  r = await call('GET', `/v1/admin/users/${people[0].id}`, { roles: 'VIEWER' });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'active');
  assert.deepEqual(r.body.profile.allergies, []);
  assert.deepEqual(r.body.history, []);
  assert.equal((await call('GET', `/v1/admin/users/${randomUUID()}`, { roles: 'VIEWER' })).status, 404);
  assert.equal((await call('GET', '/v1/admin/users?status=gone', { roles: 'VIEWER' })).status, 400);
});

test('Block: needs ADMIN and a reason, stops sign-in, refresh and profile edits; unblock restores', async () => {
  const s = await signUp();
  assert.ok(s.account_id, 'sign-up works (Keycloak running)');
  const path = `/v1/admin/users/${s.account_id}`;
  assert.equal((await call('POST', path + '/block', { roles: 'SUPPORT_MANAGER', body: { reason: 'spam' } })).status, 403);
  assert.equal((await call('POST', path + '/block', { roles: 'ADMIN', body: { reason: '' } })).status, 400);
  let r = await call('POST', path + '/block', { roles: 'ADMIN', body: { reason: 'Payment fraud' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'blocked');
  assert.equal((await call('POST', path + '/block', { roles: 'ADMIN', body: { reason: 'again' } })).body.status, 'blocked');

  r = await post('/v1/auth/refresh', { refresh_token: s.refresh_token }, null);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'ACCOUNT_BLOCKED');
  await wait(2100); // resend cooldown for the same phone
  const id = (await post('/v1/auth/otp', { phone: s.phone, purpose: 'login' })).body.challenge_id;
  r = await post('/v1/auth/otp/verify', { challenge_id: id, code: '012345', device_id: device });
  assert.equal(r.body.error.code, 'ACCOUNT_BLOCKED');
  assert.equal((await call('PATCH', '/v1/me/profile', { account: s.account_id, body: { name: 'X' } })).body.error.code, 'ACCOUNT_BLOCKED');

  r = await call('POST', path + '/unblock', { roles: 'SUPER_ADMIN', body: { reason: 'Checked, false alarm' } });
  assert.equal(r.body.status, 'active');
  const detail = await call('GET', path, { roles: 'ADMIN' });
  assert.deepEqual(detail.body.history.map((h: any) => h.action), ['account.unblock', 'account.block']);
  assert.equal(detail.body.history[1].details.reason, 'Payment fraud');
  assert.ok(detail.body.last_login_at);
});
