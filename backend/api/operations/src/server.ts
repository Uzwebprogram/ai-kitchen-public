import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import pg from 'pg';
import { KEYS, publish, published, saveDraft, versions, type Key } from './content.ts';
import { caller, Fail, header, idempotencyKey, ok, once, only, readJson, sameSecret, tx, type Caller, type Outcome } from './http.ts';
import { ERRORS, negotiate, type ErrorCode, type Lang } from './i18n.ts';
import { UUID, uuidv7 } from './ids.ts';
import { create as createNotification, dispatch, list as listNotifications, logSender, report } from './notify.ts';
import * as inbox from './inbox.ts';
import * as tickets from './tickets.ts';
import { adminList as waitlistList, CHANNELS, exportRows, join, leave, PURPOSES, stats, view as waitlistView } from './waitlist.ts';

/**
 * Operations API: published app content (CMS), air fryer waitlist and consent, support tickets,
 * notifications to the waitlist. Reachable only through the API gateway (X-Internal-Token).
 */
const internalToken = process.env.INTERNAL_TOKEN ?? '';
if (internalToken.length < 32) throw new Error('INTERNAL_TOKEN must be at least 32 characters');
const dispatchEveryMs = Number(process.env.NOTIFY_DISPATCH_INTERVAL_MS ?? 5000);
const pool = new pg.Pool({ connectionTimeoutMillis: 4000, max: 20 });
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const ROLES = {
  content: ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'CONTENT_MANAGER', 'MARKETING_MANAGER'],
  tickets: ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'SUPPORT_MANAGER'],
  waitlistView: ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'MARKETING_MANAGER', 'HARDWARE_MANAGER', 'ANALYST', 'VIEWER'],
  waitlistExport: ['SUPER_ADMIN', 'ADMIN', 'MARKETING_MANAGER'],
  notify: ['SUPER_ADMIN', 'ADMIN', 'MARKETING_MANAGER'],
  // A personal inbox message to one customer (e.g. from support) is also open to support.
  notifyAccount: ['SUPER_ADMIN', 'ADMIN', 'MARKETING_MANAGER', 'SUPPORT_MANAGER'],
};
const retryable = (code: ErrorCode) => ERRORS[code].retryable;

const cursor = {
  encode: (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString('base64url'),
  decode(raw: string | null): number {
    if (!raw) return 0;
    try {
      const o = JSON.parse(Buffer.from(raw, 'base64url').toString()).o;
      if (Number.isInteger(o) && o >= 0 && o < 100000) return o;
    } catch { /* fall through */ }
    throw new Fail('VALIDATION_ERROR', { field: 'cursor' });
  },
};
function paging(url: URL) {
  const raw = url.searchParams.get('limit');
  const limit = raw === null ? 20 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Fail('VALIDATION_ERROR', { field: 'limit' });
  return { limit, offset: cursor.decode(url.searchParams.get('cursor')) };
}
function filter(url: URL, name: string, allowed?: readonly string[] | RegExp): string | undefined {
  const v = url.searchParams.get(name);
  if (v === null || v === '') return undefined;
  const okValue = allowed instanceof RegExp ? allowed.test(v) : allowed ? allowed.includes(v) : v.length <= 40;
  if (!okValue) throw new Fail('VALIDATION_ERROR', { field: name });
  return v;
}
function requireRole(who: Caller, roles: string[]): string {
  if (!who.staffId) throw new Fail('AUTH_REQUIRED');
  if (!who.roles.some(r => roles.includes(r))) throw new Fail('FORBIDDEN');
  return who.staffId;
}
function customer(who: Caller): string {
  if (!who.accountId) throw new Fail('AUTH_REQUIRED');
  return who.accountId;
}
async function audit(db: pg.PoolClient, actor: string, action: string, type: string, id: string, details: Record<string, unknown>, requestId: string) {
  await db.query(`INSERT INTO operations.audit_log (id, actor_id, action, object_type, object_id, details, request_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [uuidv7(), actor, action, type, id, details, requestId]);
}

async function route(req: IncomingMessage, url: URL, lang: Lang, requestId: string): Promise<Outcome> {
  const path = url.pathname;
  const method = req.method ?? 'GET';
  if (method === 'GET' && path === '/healthz') return ok({ status: 'ok' });
  if (method === 'GET' && path === '/readyz') { await pool.query('SELECT 1'); return ok({ status: 'ok' }); }
  if (!path.startsWith('/v1/') && !path.startsWith('/internal/v1/')) throw new Fail('NOT_FOUND');
  if (!sameSecret(header(req, 'x-internal-token') ?? '', internalToken)) throw new Fail('AUTH_REQUIRED');
  const who = caller(req);
  const allow = (...methods: string[]) => { if (!methods.includes(method)) throw new Fail('METHOD_NOT_ALLOWED'); };
  const command = async (actor: string, name: string, run: (db: pg.PoolClient, body: Record<string, unknown>) => Promise<Outcome>) => {
    const key = idempotencyKey(req);
    const body = await readJson(req);
    return once(pool, actor, name, key, body, db => run(db, body), retryable);
  };
  const contentKey = (k: string): Key => { if (!(KEYS as readonly string[]).includes(k)) throw new Fail('NOT_FOUND'); return k as Key; };

  /* ---------- app content ---------- */
  let m = path.match(/^\/v1\/content\/([a-z_]+)$/);
  if (m) { allow('GET'); return ok(await published(pool, contentKey(m[1]), lang)); }

  /* ---------- waitlist ---------- */
  if (path === '/v1/me/waitlist') {
    allow('GET', 'PUT', 'DELETE');
    const account = customer(who);
    if (method === 'GET') return ok(await waitlistView(pool, account));
    if (method === 'DELETE') { await tx(pool, db => leave(db, account)); return ok(null, 204); }
    const body = await readJson(req);
    return ok(await tx(pool, db => join(db, account, body, lang)));
  }

  /* ---------- tickets (customer) ---------- */
  if (path === '/v1/me/tickets') {
    allow('GET', 'POST');
    const account = customer(who);
    if (method === 'GET') return ok(await tickets.listMine(pool, account));
    return command(account, 'ticket', async (db, body) => ok(await tickets.open(db, account, body), 201));
  }
  m = path.match(/^\/v1\/me\/tickets\/([0-9a-f-]{36})(\/messages)?$/);
  if (m) {
    const account = customer(who);
    if (!UUID.test(m[1])) throw new Fail('VALIDATION_ERROR', { field: 'ticket_id' });
    if (!m[2]) { allow('GET'); return ok(await tickets.detail(pool, m[1], { accountId: account })); }
    allow('POST');
    const id = m[1];
    return command(account, 'ticket-message:' + id, async (db, body) => ok(await tickets.customerReply(db, account, id, body), 201));
  }

  /* ---------- notification inbox (customer) ---------- */
  if (path === '/v1/me/notifications') {
    allow('GET');
    return ok(await inbox.list(pool, customer(who), lang, url));
  }
  if (path === '/v1/me/notifications/read-all') {
    allow('POST');
    const account = customer(who);
    return ok(await tx(pool, db => inbox.markAllRead(db, account)));
  }
  m = path.match(/^\/v1\/me\/notifications\/([^/]+)\/read$/);
  if (m) {
    allow('POST');
    const account = customer(who);
    if (!UUID.test(m[1])) throw new Fail('VALIDATION_ERROR', { field: 'notification_id' });
    const id = m[1];
    await tx(pool, db => inbox.markRead(db, account, id));
    return ok(null, 204);
  }

  /* ---------- admin: content ---------- */
  m = path.match(/^\/v1\/admin\/content\/([a-z_]+)(\/draft|\/publish|\/versions\/(\d{1,6})\/publish)?$/);
  if (m) {
    const key = contentKey(m[1]);
    const staff = requireRole(who, ROLES.content);
    if (!m[2]) { allow('GET'); return ok(await versions(pool, key)); }
    if (m[2] === '/draft') {
      allow('PUT');
      const body = await readJson(req);
      only(body, ['body', 'base_version']);
      if (!Number.isInteger(body.base_version)) throw new Fail('VALIDATION_ERROR', { field: 'base_version' });
      const version = await tx(pool, async db => {
        const v = await saveDraft(db, key, body.body, body.base_version as number, staff);
        await audit(db, staff, 'content.draft', 'content', `${key}@${v}`, { roles: who.roles }, requestId);
        return v;
      });
      return ok({ key, version, status: 'draft' });
    }
    allow('POST');
    const from = m[3] ? Number(m[3]) : undefined;
    return command(staff, `content-publish:${key}:${from ?? 'draft'}`, async db => {
      const version = await publish(db, key, staff, from);
      await audit(db, staff, from ? 'content.rollback' : 'content.publish', 'content', `${key}@${version}`, { from_version: from ?? null, roles: who.roles }, requestId);
      return ok({ key, version, status: 'published' });
    });
  }

  /* ---------- admin: tickets ---------- */
  if (path === '/v1/admin/tickets') {
    allow('GET');
    requireRole(who, ROLES.tickets);
    const { limit, offset } = paging(url);
    const uuid = /^[0-9a-f-]{36}$/;
    const r = await tickets.adminList(pool, {
      status: filter(url, 'status', tickets.STATUSES), type: filter(url, 'type', tickets.TYPES), priority: filter(url, 'priority', tickets.PRIORITIES),
      assignee: filter(url, 'assignee_id', uuid), account: filter(url, 'account_id', uuid),
    }, limit, offset);
    return ok({ items: r.items, counts: r.counts, next_cursor: r.more ? cursor.encode(offset + limit) : null });
  }
  m = path.match(/^\/v1\/admin\/tickets\/([0-9a-f-]{36})(\/messages)?$/);
  if (m) {
    const staff = requireRole(who, ROLES.tickets);
    if (!UUID.test(m[1])) throw new Fail('VALIDATION_ERROR', { field: 'ticket_id' });
    const id = m[1];
    if (!m[2]) {
      allow('GET', 'PATCH');
      if (method === 'GET') return ok(await tickets.detail(pool, id, { staff: true }));
      const body = await readJson(req);
      return ok(await tx(pool, db => tickets.update(db, staff, id, body)));
    }
    allow('POST');
    return command(staff, 'staff-message:' + id, async (db, body) => ok(await tickets.staffReply(db, staff, id, body), 201));
  }

  /* ---------- admin: waitlist ---------- */
  if (path === '/v1/admin/waitlist') {
    allow('GET');
    requireRole(who, ROLES.waitlistView);
    const { limit, offset } = paging(url);
    const r = await waitlistList(pool, { city: filter(url, 'city'), channel: filter(url, 'channel', CHANNELS) }, limit, offset, false);
    return ok({ items: r.items, next_cursor: r.more ? cursor.encode(offset + limit) : null });
  }
  if (path === '/v1/admin/waitlist/stats') { allow('GET'); requireRole(who, ROLES.waitlistView); return ok(await stats(pool)); }
  if (path === '/v1/admin/waitlist/exports') {
    allow('POST');
    const staff = requireRole(who, ROLES.waitlistExport);
    return command(staff, 'waitlist-export', async (db, body) => {
      only(body, ['purpose', 'reason', 'city', 'channel']);
      if (!(PURPOSES as readonly string[]).includes(body.purpose as string)) throw new Fail('VALIDATION_ERROR', { field: 'purpose' });
      if (typeof body.reason !== 'string' || body.reason.trim().length < 3 || body.reason.length > 300) throw new Fail('VALIDATION_ERROR', { field: 'reason' });
      if (body.city !== undefined && (typeof body.city !== 'string' || body.city.length > 40)) throw new Fail('VALIDATION_ERROR', { field: 'city' });
      if (body.channel !== undefined && !(CHANNELS as readonly string[]).includes(body.channel as string)) throw new Fail('VALIDATION_ERROR', { field: 'channel' });
      const filters = { city: body.city as string | undefined, channel: body.channel as string | undefined };
      const rows = await exportRows(db, body.purpose as string, filters);
      const exportId = uuidv7();
      await audit(db, staff, 'waitlist.export', 'waitlist_export', exportId,
        { purpose: body.purpose, reason: body.reason.trim(), filters, rows: rows.length, roles: who.roles }, requestId);
      return ok({ id: exportId, purpose: body.purpose, filters, count: rows.length, items: rows }, 201);
    });
  }

  /* ---------- admin: notifications ---------- */
  if (path === '/v1/admin/notifications') {
    allow('GET', 'POST');
    const staff = requireRole(who, method === 'GET' ? ROLES.notify : ROLES.notifyAccount);
    if (method === 'GET') return ok(await listNotifications(pool));
    return command(staff, 'notification', async (db, body) => {
      if (body.audience !== 'account' && !who.roles.some(r => ROLES.notify.includes(r))) throw new Fail('FORBIDDEN');
      const created = await createNotification(db, staff, body);
      await audit(db, staff, 'notification.create', 'notification', created.id, { audience: body.audience ?? 'waitlist', account_id: body.account_id ?? null, purpose: body.purpose, channel: body.channel, queued: created.queued, roles: who.roles }, requestId);
      return ok(created, 201);
    });
  }
  m = path.match(/^\/v1\/admin\/notifications\/([0-9a-f-]{36})$/);
  if (m) { allow('GET'); requireRole(who, ROLES.notify); return ok(await report(pool, m[1])); }

  if (path === '/internal/v1/notifications/dispatch') {
    allow('POST');
    if (who.accountId || who.staffId) throw new Fail('FORBIDDEN');
    return ok(await dispatch(pool, logSender));
  }
  throw new Fail('NOT_FOUND');
}

function send(res: ServerResponse, requestId: string, lang: Lang, outcome: Outcome): void {
  const headers: Record<string, string> = { 'X-Request-Id': requestId, 'Cache-Control': 'no-store', Vary: 'Accept-Language', 'Content-Language': lang };
  if (outcome.error) {
    const e = ERRORS[outcome.error];
    headers['Content-Type'] = 'application/json';
    res.writeHead(e.status, headers).end(JSON.stringify({
      error: { code: outcome.error, message: e.message[lang], details: outcome.details ?? {}, request_id: requestId, retryable: e.retryable },
    }));
    return;
  }
  if (outcome.status === 204) { res.writeHead(204, headers).end(); return; }
  headers['Content-Type'] = 'application/json';
  res.writeHead(outcome.status, headers).end(JSON.stringify(outcome.body ?? null));
}

const server = http.createServer(async (req, res) => {
  const incoming = header(req, 'x-request-id');
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : uuidv7();
  const lang = negotiate(req.headers['accept-language']);
  let outcome: Outcome;
  try {
    outcome = await route(req, new URL(req.url ?? '/', 'http://localhost'), lang, requestId);
  } catch (err) {
    if (err instanceof Fail) outcome = { status: 0, error: err.code, details: err.details };
    else {
      console.error(JSON.stringify({ level: 'error', request_id: requestId, error: err instanceof Error ? err.message : 'unknown' }));
      const code = String((err as { code?: unknown })?.code ?? '');
      const down = /^(08|53|57|40)/.test(code) || ['ECONNREFUSED', 'ETIMEDOUT'].includes(code) || /timeout|terminated/i.test(String(err));
      outcome = { status: 0, error: down ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR' };
    }
  }
  send(res, requestId, lang, outcome);
});

const port = Number(process.env.PORT ?? 3400);
server.listen(port, () => console.log(JSON.stringify({ level: 'info', msg: 'operations listening', port })));
let timer: NodeJS.Timeout | undefined;
if (dispatchEveryMs > 0) {
  let running = false;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    dispatch(pool, logSender).catch(err => console.error(JSON.stringify({ level: 'warn', msg: 'dispatch failed', error: String(err) })))
      .finally(() => { running = false; });
  }, dispatchEveryMs);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => { clearInterval(timer); server.close(() => pool.end().finally(() => process.exit(0))); });
}
