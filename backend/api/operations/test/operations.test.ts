import net from 'node:net';
// Operations against real PostgreSQL (npm run migrate && npm run seed first, then run with the operations_app role).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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

before(async () => {
  child = spawn(process.execPath, ['src/server.ts'], {
    env: { ...process.env, PORT: port, INTERNAL_TOKEN: TOKEN, NOTIFY_DISPATCH_INTERVAL_MS: '0' }, stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await wait(100); } }
});
after(async () => { child.kill(); await db.end(); });

type Opts = { lang?: string; account?: string; staff?: [string, string]; method?: string; body?: unknown; key?: string | null; token?: string | null };
async function call(path: string, o: Opts = {}) {
  const headers: Record<string, string> = { 'Accept-Language': o.lang ?? 'en' };
  if (o.token !== null) headers['X-Internal-Token'] = o.token ?? TOKEN;
  if (o.account) headers['X-Account-Id'] = o.account;
  if (o.staff) { headers['X-Staff-Id'] = o.staff[0]; headers['X-Staff-Roles'] = o.staff[1]; }
  const method = o.method ?? (o.body !== undefined ? 'POST' : 'GET');
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  if (o.body !== undefined && method === 'POST' && o.key !== null) headers['Idempotency-Key'] = o.key ?? randomUUID();
  const r = await fetch(base + path, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
const staff = (role: string): [string, string] => [randomUUID(), role];
const form = (over: Record<string, unknown> = {}) => ({
  name: 'Aziz', phone: '90 123-45-67', city: 'Toshkent', channels: ['telegram'], device_launch_consent: true, text_version: 'v1.2', ...over,
});

test('published content is public and localised; drafts are not', async () => {
  assert.equal((await call('/v1/content/home', { token: null })).status, 401);
  const ru = await call('/v1/content/device_card', { lang: 'ru' });
  assert.equal(ru.status, 200);
  assert.equal(ru.body.content.title, 'Умный аэрогриль');
  assert.equal(ru.body.content.faq[0].q, 'Когда начнутся продажи?');
  assert.equal(ru.body.content.consent.text_version, 'v1.2');
  const cfg = await call('/v1/content/app_config');
  assert.equal(cfg.body.content.maintenance.active, false);
  assert.equal(cfg.body.content.flags.fryer_card, true);
  assert.equal((await call('/v1/content/nope')).status, 404);
});

test('CMS: roles, translation check, draft -> publish, version conflict, rollback, audit', async () => {
  const content = staff('CONTENT_MANAGER');
  assert.equal((await call('/v1/admin/content/app_config', { staff: staff('SUPPORT_MANAGER') })).status, 403);
  const current = await call('/v1/admin/content/app_config', { staff: content });
  const pub = current.body.published;
  const body = structuredClone(pub.body);
  body.maintenance = { active: true, message: { uz: 'Texnik ishlar', ru: 'Техработы', en: '' } };
  const missing = await call('/v1/admin/content/app_config/draft', { method: 'PUT', staff: content, body: { body, base_version: pub.version } });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, 'TRANSLATION_MISSING');
  assert.deepEqual(missing.body.error.details, { field: 'maintenance.message', lang: 'en' });
  body.maintenance.message.en = 'Maintenance';
  const draft = await call('/v1/admin/content/app_config/draft', { method: 'PUT', staff: content, body: { body, base_version: pub.version } });
  assert.equal(draft.status, 200);
  const stale = await call('/v1/admin/content/app_config/draft', { method: 'PUT', staff: content, body: { body, base_version: pub.version } });
  assert.equal(stale.body.error.code, 'VERSION_CONFLICT');
  assert.equal((await call('/v1/content/app_config')).body.content.maintenance.active, false, 'a draft does not reach the app');

  const published = await call('/v1/admin/content/app_config/publish', { staff: content, body: {} });
  assert.equal(published.status, 200);
  assert.equal(published.body.version, draft.body.version);
  const live = await call('/v1/content/app_config', { lang: 'ru' });
  assert.equal(live.body.content.maintenance.active, true);
  assert.equal(live.body.content.maintenance.message, 'Техработы');
  assert.equal((await call('/v1/admin/content/app_config/publish', { staff: content, body: {} })).body.error.code, 'NO_DRAFT');

  const rollback = await call(`/v1/admin/content/app_config/versions/${pub.version}/publish`, { staff: content, body: {} });
  assert.equal(rollback.status, 200);
  assert.ok(rollback.body.version > draft.body.version, 'rollback is a new version');
  assert.equal((await call('/v1/content/app_config')).body.content.maintenance.active, false);
  const actions = (await db.query(`SELECT action FROM operations.audit_log WHERE actor_id = $1 ORDER BY created_at`, [content[0]])).rows.map(r => r.action);
  assert.deepEqual(actions, ['content.draft', 'content.publish', 'content.rollback']);
});

test('waitlist: consent required, repeat updates without duplicate, channels change consent, withdraw', async () => {
  const account = randomUUID();
  assert.equal((await call('/v1/me/waitlist', { method: 'PUT', account, body: form({ device_launch_consent: false }) })).body.error.code, 'CONSENT_REQUIRED');
  const oldText = await call('/v1/me/waitlist', { method: 'PUT', account, body: form({ text_version: 'v1.0' }) });
  assert.equal(oldText.body.error.details.current, 'v1.2');
  assert.equal((await call('/v1/me/waitlist', { method: 'PUT', account, body: form({ phone: '+7 900 123 45 67' }) })).body.error.details.field, 'phone');

  const first = await call('/v1/me/waitlist', { method: 'PUT', account, body: form({ marketing_consent: true }) });
  assert.equal(first.status, 200);
  assert.equal(first.body.joined, true);
  assert.equal(first.body.entry.phone, '+998901234567');
  assert.deepEqual(first.body.consents.map((c: any) => `${c.purpose}:${c.channel}`), ['device_launch:telegram', 'marketing:telegram']);

  const again = await call('/v1/me/waitlist', { method: 'PUT', account, body: form({ city: 'Samarqand', channels: ['sms', 'telegram'] }) });
  assert.equal(again.body.entry.city, 'Samarqand');
  assert.deepEqual(again.body.consents.map((c: any) => `${c.purpose}:${c.channel}`), ['device_launch:sms', 'device_launch:telegram']);
  const rows = (await db.query('SELECT submissions FROM operations.waitlist_entry WHERE account_id = $1', [account])).rows;
  assert.deepEqual(rows, [{ submissions: 2 }], 'one entry, two submissions');
  const history = (await db.query('SELECT purpose, withdrawn_at IS NOT NULL AS closed FROM operations.consent WHERE account_id = $1 ORDER BY granted_at, purpose', [account])).rows;
  assert.equal(history.filter(h => h.closed).length, 1, 'marketing consent was closed, telegram launch consent kept');

  assert.equal((await call('/v1/me/waitlist', { method: 'DELETE', account })).status, 204);
  const left = await call('/v1/me/waitlist', { account });
  assert.equal(left.body.joined, false);
  assert.deepEqual(left.body.consents, []);
});

test('notifications: only consenting people are queued; a withdrawal after queueing skips delivery', async () => {
  const marketing = staff('MARKETING_MANAGER');
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  await call('/v1/me/waitlist', { method: 'PUT', account: a, body: form({ channels: ['sms'] }) });
  await call('/v1/me/waitlist', { method: 'PUT', account: b, body: form({ channels: ['sms'] }) });
  await call('/v1/me/waitlist', { method: 'PUT', account: c, body: form({ channels: ['push'] }) });
  const text = { title: { uz: 'Sotuv boshlandi', ru: 'Продажи начались', en: 'On sale now' }, body: { uz: 'Buyurtma bering', ru: 'Заказывайте', en: 'Order now' } };
  assert.equal((await call('/v1/admin/notifications', { staff: staff('CONTENT_MANAGER'), body: { purpose: 'device_launch', channel: 'sms', ...text } })).status, 403);
  assert.equal((await call('/v1/admin/notifications', { staff: marketing, body: { purpose: 'device_launch', channel: 'sms', ...text, title: { uz: 'x', ru: 'x' } } })).body.error.code, 'TRANSLATION_MISSING');
  const n = await call('/v1/admin/notifications', { staff: marketing, body: { purpose: 'device_launch', channel: 'sms', ...text } });
  assert.equal(n.status, 201);
  const mine = (await db.query('SELECT account_id FROM operations.delivery WHERE notification_id = $1', [n.body.id])).rows.map(r => r.account_id);
  assert.ok(mine.includes(a) && mine.includes(b) && !mine.includes(c), 'push-only person is not queued for SMS');

  await call('/v1/me/waitlist', { method: 'DELETE', account: b }); // withdraws after queueing
  assert.equal((await call('/internal/v1/notifications/dispatch', { account: a, method: 'POST' })).status, 403);
  let total = { sent: 0, skipped_no_consent: 0 };
  for (;;) {
    const r = (await call('/internal/v1/notifications/dispatch', { method: 'POST' })).body;
    total = { sent: total.sent + r.sent, skipped_no_consent: total.skipped_no_consent + r.skipped_no_consent };
    if (r.sent + r.skipped_no_consent + r.failed === 0) break;
  }
  const statusOf = async (acc: string) => (await db.query('SELECT status FROM operations.delivery WHERE notification_id = $1 AND account_id = $2', [n.body.id, acc])).rows[0].status;
  assert.equal(await statusOf(a), 'sent');
  assert.equal(await statusOf(b), 'skipped_no_consent');
  const rep = await call(`/v1/admin/notifications/${n.body.id}`, { staff: marketing });
  assert.equal(rep.body.deliveries.queued, 0);
  assert.ok(rep.body.deliveries.skipped_no_consent >= 1);
});

test('admin waitlist: masked list, stats, export only for allowed roles with purpose audited', async () => {
  const account = randomUUID();
  await call('/v1/me/waitlist', { method: 'PUT', account, body: form({ city: 'Nukus', channels: ['push'], marketing_consent: true }) });
  const list = await call('/v1/admin/waitlist?city=Nukus', { staff: staff('VIEWER') });
  assert.equal(list.status, 200);
  const row = list.body.items.find((r: any) => r.account_id === account);
  assert.equal(row.phone, '+99890***67');
  assert.equal(row.marketing, true);
  const s = await call('/v1/admin/waitlist/stats', { staff: staff('ANALYST') });
  assert.ok(s.body.active >= 1);
  assert.ok(s.body.by_city.some((c: any) => c.city === 'Nukus'));
  assert.equal((await call('/v1/admin/waitlist/exports', { staff: staff('VIEWER'), body: { purpose: 'marketing', reason: 'launch' } })).status, 403);
  assert.equal((await call('/v1/admin/waitlist/exports', { staff: staff('ADMIN'), body: { purpose: 'marketing' } })).body.error.details.field, 'reason');
  const admin = staff('ADMIN');
  const exp = await call('/v1/admin/waitlist/exports', { staff: admin, body: { purpose: 'marketing', reason: 'Nukus launch campaign', city: 'Nukus' } });
  assert.equal(exp.status, 201);
  assert.ok(exp.body.items.some((r: any) => r.account_id === account && r.phone === '+998901234567'));
  const logged = (await db.query(`SELECT details FROM operations.audit_log WHERE actor_id = $1 AND action = 'waitlist.export'`, [admin[0]])).rows[0].details;
  assert.equal(logged.purpose, 'marketing');
  assert.equal(logged.reason, 'Nukus launch campaign');
  assert.deepEqual(logged.filters, { city: 'Nukus' });
});

test('tickets: customer opens and replies; staff work the queue with history; notes stay internal', async () => {
  const account = randomUUID(), other = randomUUID();
  const support = staff('SUPPORT_MANAGER');
  const key = randomUUID();
  const opened = await call('/v1/me/tickets', { account, key, body: { type: 'payment', subject: 'Toʻlov oʻtmadi', message: 'Karta rad etildi' } });
  assert.equal(opened.status, 201);
  assert.equal(opened.body.priority, 'high');
  assert.equal((await call('/v1/me/tickets', { account, key, body: { type: 'payment', subject: 'Toʻlov oʻtmadi', message: 'Karta rad etildi' } })).body.id, opened.body.id, 'replayed');
  const id = opened.body.id;
  assert.equal((await call(`/v1/me/tickets/${id}`, { account: other })).status, 404);
  assert.equal((await call('/v1/admin/tickets', { staff: staff('CONTENT_MANAGER') })).status, 403);

  const queue = await call(`/v1/admin/tickets?status=open&account_id=${account}`, { staff: support });
  assert.equal(queue.body.items[0].id, id);
  assert.ok(queue.body.counts.open >= 1);
  const t = await call(`/v1/admin/tickets/${id}`, { staff: support });
  const upd = await call(`/v1/admin/tickets/${id}`, { method: 'PATCH', staff: support, body: { status: 'in_progress', assignee_id: support[0], version: t.body.version } });
  assert.equal(upd.status, 200);
  assert.equal((await call(`/v1/admin/tickets/${id}`, { method: 'PATCH', staff: support, body: { priority: 'urgent', version: t.body.version } })).body.error.code, 'VERSION_CONFLICT');

  await call(`/v1/admin/tickets/${id}/messages`, { staff: support, body: { message: 'Bank bilan tekshirilmoqda', internal: true } });
  const reply = await call(`/v1/admin/tickets/${id}/messages`, { staff: support, body: { message: 'Qayta urinib koʻring, iltimos' } });
  assert.equal(reply.body.status, 'waiting_customer');
  const seen = await call(`/v1/me/tickets/${id}`, { account });
  assert.deepEqual(seen.body.messages.map((m: any) => m.author_type), ['customer', 'staff'], 'internal note hidden');
  assert.equal('author_id' in seen.body.messages[1], false);
  const back = await call(`/v1/me/tickets/${id}/messages`, { account, body: { message: 'Endi oʻtdi, rahmat' } });
  assert.equal(back.body.status, 'open', 'customer reply reopens');

  const full = await call(`/v1/admin/tickets/${id}`, { staff: support });
  assert.deepEqual(full.body.history.map((h: any) => `${h.field}:${h.new_value}`), ['status:in_progress', `assignee_id:${support[0]}`, 'status:waiting_customer', 'status:open']);
  await call(`/v1/admin/tickets/${id}`, { method: 'PATCH', staff: support, body: { status: 'closed', version: full.body.version } });
  assert.equal((await call(`/v1/me/tickets/${id}/messages`, { account, body: { message: 'yana' } })).body.error.code, 'TICKET_CLOSED');
  assert.equal((await call('/v1/me/tickets', { account })).body.items[0].status, 'closed');
});

test('inbox: service messages to everyone or one account, delivered campaigns, read state', async () => {
  const [me, other] = [randomUUID(), randomUUID()];
  const text = (t: string) => ({ title: { uz: `${t} uz`, ru: `${t} ru`, en: `${t} en` }, body: { uz: 'Matn', ru: 'Текст', en: 'Text' } });
  const support = staff('SUPPORT_MANAGER');
  // Support may write to one person only; broadcasts stay with marketing.
  assert.equal((await call('/v1/admin/notifications', { staff: support, body: { audience: 'all', purpose: 'service', channel: 'inbox', ...text('All') } })).status, 403);
  const bad = await call('/v1/admin/notifications', { staff: support, body: { audience: 'account', purpose: 'marketing', channel: 'inbox', account_id: me, ...text('X') } });
  assert.equal(bad.body.error.details.field, 'purpose');
  assert.equal((await call('/v1/admin/notifications', { staff: support, body: { audience: 'account', purpose: 'service', channel: 'inbox', ...text('X') } })).body.error.details.field, 'account_id');

  const all = await call('/v1/admin/notifications', { staff: staff('MARKETING_MANAGER'), body: { audience: 'all', purpose: 'service', channel: 'inbox', ...text('All') } });
  assert.equal(all.status, 201);
  assert.equal(all.body.queued, 0);
  const personal = await call('/v1/admin/notifications', { staff: support, body: { audience: 'account', account_id: me, purpose: 'service', channel: 'inbox', ...text('Personal') } });
  assert.equal(personal.status, 201);

  let r = await call('/v1/me/notifications?limit=1', { account: me, lang: 'ru' });
  assert.equal(r.status, 200);
  assert.equal(r.body.items[0].title, 'Personal ru');
  assert.equal(r.body.items[0].personal, true);
  assert.equal(r.body.items[0].read, false);
  assert.ok(r.body.unread_count >= 2);
  const before = r.body.unread_count;
  const page2 = await call(`/v1/me/notifications?limit=1&cursor=${r.body.next_cursor}`, { account: me, lang: 'ru' });
  assert.equal(page2.body.items[0].title, 'All ru');

  const theirs = await call('/v1/me/notifications?limit=100', { account: other });
  assert.ok(!theirs.body.items.some((i: any) => i.id === personal.body.id), 'personal message stays personal');
  assert.equal((await call(`/v1/me/notifications/${personal.body.id}/read`, { account: other, method: 'POST' })).status, 404);

  assert.equal((await call(`/v1/me/notifications/${personal.body.id}/read`, { account: me, method: 'POST' })).status, 204);
  assert.equal((await call(`/v1/me/notifications/${personal.body.id}/read`, { account: me, method: 'POST' })).status, 204);
  r = await call('/v1/me/notifications?unread=true&limit=100', { account: me });
  assert.equal(r.body.unread_count, before - 1);
  assert.ok(!r.body.items.some((i: any) => i.id === personal.body.id));
  const marked = await call('/v1/me/notifications/read-all', { account: me, method: 'POST' });
  assert.equal(marked.body.marked, before - 1);
  assert.equal((await call('/v1/me/notifications', { account: me })).body.unread_count, 0);
  assert.equal((await call('/v1/me/notifications')).status, 401);

  const rep = await call(`/v1/admin/notifications/${personal.body.id}`, { staff: staff('MARKETING_MANAGER') });
  assert.equal(rep.body.audience, 'account');
  assert.equal(rep.body.account_id, me);
  assert.equal(rep.body.read, 1);
});
