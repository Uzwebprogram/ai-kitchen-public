import { timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import pg from 'pg';
import { categories, favoritesOf, listRecipes, matchRecipes, products, recipeDetail, summary } from './catalog.ts';
import * as sessions from './sessions.ts';
import * as food from './nutrition.ts';
import { askAi, callId, productsBySlug, vocabulary } from './scans.ts';
import { ERRORS, negotiate, type ErrorCode, type Lang } from './i18n.ts';
import { UUID, uuidv7 } from './ids.ts';

/**
 * Kitchen API: catalog, recipes, matching by products, favourites, and recipe publishing for staff.
 * Reachable only through the API gateway: every /v1 call must carry X-Internal-Token, and the
 * gateway (which verified the Keycloak JWT) passes the caller as X-Account-Id or X-Staff-Id/-Roles.
 */
const internalToken = process.env.INTERNAL_TOKEN ?? '';
if (internalToken.length < 32) throw new Error('INTERNAL_TOKEN must be at least 32 characters');
const pool = new pg.Pool({ connectionTimeoutMillis: 4000, max: 20 });
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ADMIN_VIEW = ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'CONTENT_MANAGER'];
const ADMIN_PUBLISH = ['SUPER_ADMIN', 'ADMIN'];
/** AI Core base URL; optional so older local runners keep working (scans answer 503 until it is set). */
const aiUrl = (process.env.AI_URL ?? '').replace(/\/+$/, '');
const aiTimeoutMs = Number(process.env.AI_TIMEOUT_MS ?? 20000);
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;

type Outcome = { status: number; body: unknown; error?: ErrorCode; details?: Record<string, unknown> };
type Caller = { accountId: string | null; staffId: string | null; roles: string[] };
class Fail extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;
  constructor(code: ErrorCode, details: Record<string, unknown> = {}) { super(code); this.code = code; this.details = details; }
}
const ok = (body: unknown, status = 200): Outcome => ({ status, body });

function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
}

function trusted(req: IncomingMessage): boolean {
  const given = Buffer.from(header(req, 'x-internal-token') ?? '');
  const want = Buffer.from(internalToken);
  return given.length === want.length && timingSafeEqual(given, want);
}

function caller(req: IncomingMessage): Caller {
  const account = header(req, 'x-account-id');
  const staff = header(req, 'x-staff-id');
  return {
    accountId: account && UUID.test(account) ? account : null,
    staffId: staff && UUID.test(staff) ? staff : null,
    roles: staff ? (header(req, 'x-staff-roles') ?? '').split(',').map(s => s.trim()).filter(Boolean) : [],
  };
}

async function readJson(req: IncomingMessage, maxBytes = 16384): Promise<Record<string, unknown>> {
  if (!(header(req, 'content-type') ?? '').startsWith('application/json')) throw new Fail('VALIDATION_ERROR');
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > maxBytes) throw new Fail('VALIDATION_ERROR', { field: 'body', max_bytes: maxBytes });
    parts.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* fall through */ }
  throw new Fail('VALIDATION_ERROR');
}

function list(value: string | null, allowed?: RegExp): string[] | undefined {
  if (!value) return undefined;
  const items = value.split(',').map(s => s.trim()).filter(Boolean);
  if (allowed && !items.every(i => allowed.test(i))) throw new Fail('VALIDATION_ERROR', { field: 'filter' });
  return items;
}

function intParam(url: URL, name: string, min: number, max: number, fallback?: number): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Fail('VALIDATION_ERROR', { field: name });
  return n;
}

/** Opaque cursor: base64url of the next offset. Clients must not build it themselves. */
const cursor = { encode: (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString('base64url'),
  decode(raw: string | null): number {
    if (!raw) return 0;
    try {
      const o = JSON.parse(Buffer.from(raw, 'base64url').toString()).o;
      if (Number.isInteger(o) && o >= 0 && o < 100000) return o;
    } catch { /* fall through */ }
    throw new Fail('VALIDATION_ERROR', { field: 'cursor' });
  } };

async function recipes(url: URL, lang: Lang, who: Caller, admin: boolean): Promise<Outcome> {
  const limit = intParam(url, 'limit', 1, 50, 20)!;
  const offset = cursor.decode(url.searchParams.get('cursor'));
  const category = url.searchParams.get('category') ?? undefined;
  const cuisine = url.searchParams.get('cuisine') ?? undefined;
  if (category && !SLUG.test(category)) throw new Fail('VALIDATION_ERROR', { field: 'category' });
  if (cuisine && !['uz', 'int'].includes(cuisine)) throw new Fail('VALIDATION_ERROR', { field: 'cuisine' });
  const q = url.searchParams.get('q')?.trim();
  if (q && q.length > 80) throw new Fail('VALIDATION_ERROR', { field: 'q' });
  const { rows, more } = await listRecipes(pool, {
    category, cuisine, q: q || undefined, limit, offset,
    maxMinutes: intParam(url, 'max_minutes', 1, 1440),
    levels: list(url.searchParams.get('level'), /^(easy|medium|hard)$/),
    excludeAllergens: list(url.searchParams.get('exclude_allergens'), /^[a-z_]{2,20}$/),
    includeUnpublished: admin,
  });
  const favorites = admin ? null : await favoritesOf(pool, who.accountId);
  return ok({
    items: rows.map(r => ({ ...summary(r, lang, favorites), ...(admin ? { published: r.published, updated_at: r.updated_at } : {}) })),
    next_cursor: more ? cursor.encode(offset + limit) : null,
  });
}

function requireRole(who: Caller, roles: string[]): void {
  if (!who.staffId) throw new Fail('AUTH_REQUIRED');
  if (!who.roles.some(r => roles.includes(r))) throw new Fail('FORBIDDEN');
}

async function sessionCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof sessions.SessionError) throw new Fail(err.code, err.details);
    throw err;
  }
}

/** POST /v1/scans: photo in, recognised catalog products (and recipes they make) out. */
async function scan(req: IncomingMessage, accountId: string, lang: Lang, requestId: string): Promise<Outcome> {
  const key = header(req, 'idempotency-key');
  if (key !== undefined && !IDEMPOTENCY_KEY.test(key)) throw new Fail('VALIDATION_ERROR', { field: 'Idempotency-Key' });
  const body = await readJson(req, 3 * 1024 * 1024);
  if (Object.keys(body).some(k => k !== 'image_base64') || typeof body.image_base64 !== 'string' || !body.image_base64)
    throw new Fail('VALIDATION_ERROR', { field: 'image_base64' });
  if (!aiUrl) throw new Fail('SERVICE_UNAVAILABLE');
  const id = callId(accountId, key);
  let answer;
  try {
    answer = await askAi(aiUrl, internalToken, requestId, lang,
      { call_id: id, account_id: accountId, lang, image_base64: body.image_base64, vocabulary: await vocabulary(pool, lang) }, aiTimeoutMs);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', request_id: requestId, upstream: 'ai', error: err instanceof Error ? err.message : 'unknown' }));
    throw new Fail('SERVICE_UNAVAILABLE');
  }
  const error = answer.body?.error;
  if (answer.status === 429 && error?.code === 'QUOTA_EXCEEDED') throw new Fail('QUOTA_EXCEEDED', error.details ?? {});
  if (answer.status === 400 && error?.code === 'VALIDATION_ERROR' && error.details?.field === 'image_base64')
    throw new Fail('VALIDATION_ERROR', error.details);
  if (answer.status !== 200 || !answer.body?.observation) throw new Fail('SERVICE_UNAVAILABLE');
  const found: { slug: string; confidence: number }[] = answer.body.observation.candidates ?? [];
  const known = await productsBySlug(pool, found.map(c => c.slug), lang);
  const items = found.filter(c => known.has(c.slug)).map(c => ({ ...known.get(c.slug)!, confidence: c.confidence }));
  return ok({
    scan_id: id,
    status: answer.body.status,
    reason: answer.body.reason ?? null,
    allowed_mode: answer.body.allowed_mode ?? null,
    products: items,
    recipes: items.length ? await matchRecipes(pool, items.map(p => p.slug), lang, await favoritesOf(pool, accountId), 20) : [],
    // Which model answered (provider local = our own model; fallback_used = the backup answered).
    source: answer.body.source ? { provider: answer.body.source.provider, model: answer.body.source.model, fallback_used: answer.body.source.fallback_used } : null,
  });
}

async function route(req: IncomingMessage, url: URL, lang: Lang, requestId: string): Promise<Outcome> {
  const path = url.pathname;
  const method = req.method ?? 'GET';
  if (method === 'GET' && path === '/healthz') return ok({ status: 'ok' });
  if (method === 'GET' && path === '/readyz') { await pool.query('SELECT 1'); return ok({ status: 'ok' }); }
  if (!path.startsWith('/v1/')) throw new Fail('NOT_FOUND');
  if (!trusted(req)) throw new Fail('AUTH_REQUIRED');
  const who = caller(req);
  const only = (...allowed: string[]) => { if (!allowed.includes(method)) throw new Fail('METHOD_NOT_ALLOWED'); };

  if (path === '/v1/catalog/categories') { only('GET'); return ok({ items: await categories(pool, lang) }); }
  if (path === '/v1/catalog/products') { only('GET'); return ok({ items: await products(pool, lang) }); }
  if (path === '/v1/recipes') { only('GET'); return recipes(url, lang, who, false); }
  if (path === '/v1/recipes/match') {
    only('POST');
    const body = await readJson(req);
    const slugs = body.product_slugs;
    if (Object.keys(body).length !== 1 || !Array.isArray(slugs) || slugs.length === 0 || slugs.length > 100
        || !slugs.every(s => typeof s === 'string' && SLUG.test(s))) throw new Fail('VALIDATION_ERROR', { field: 'product_slugs' });
    return ok({ items: await matchRecipes(pool, [...new Set(slugs as string[])], lang, await favoritesOf(pool, who.accountId), 20) });
  }
  let m = path.match(/^\/v1\/recipes\/([a-z0-9-]{1,64})$/);
  if (m) {
    only('GET');
    const recipe = await recipeDetail(pool, m[1], lang, await favoritesOf(pool, who.accountId));
    if (!recipe) throw new Fail('NOT_FOUND');
    return ok(recipe);
  }

  if (path === '/v1/scans') {
    only('POST');
    if (!who.accountId) throw new Fail('AUTH_REQUIRED');
    return scan(req, who.accountId, lang, requestId);
  }

  if (path === '/v1/me/cooking-sessions') {
    only('GET', 'POST');
    if (!who.accountId) throw new Fail('AUTH_REQUIRED');
    if (method === 'GET') return ok({ items: await sessions.list(pool, who.accountId, list(url.searchParams.get('status'), /^(active|paused|completed|abandoned)$/), lang) });
    const startBody = await readJson(req);
    const r = await sessionCall(() => sessions.start(pool, who.accountId!, startBody, lang));
    return ok(r.session, r.created ? 201 : 200);
  }
  m = path.match(/^\/v1\/me\/cooking-sessions\/([0-9a-f-]{36})(\/actions)?$/);
  if (m) {
    if (!who.accountId) throw new Fail('AUTH_REQUIRED');
    if (!UUID.test(m[1])) throw new Fail('NOT_FOUND');
    if (!m[2]) { only('GET'); return ok(await sessionCall(() => sessions.get(pool, m![1], who.accountId!, lang))); }
    only('POST');
    const body = await readJson(req);
    return ok(await sessionCall(() => sessions.act(pool, m![1], who.accountId!, body, lang)));
  }

  if (path === '/v1/me/nutrition') {
    only('GET');
    if (!who.accountId) throw new Fail('AUTH_REQUIRED');
    const to = url.searchParams.get('to') ?? food.today();
    const from = url.searchParams.get('from') ?? food.defaultFrom(to);
    if (!food.isDay(from)) throw new Fail('VALIDATION_ERROR', { field: 'from' });
    if (!food.isDay(to)) throw new Fail('VALIDATION_ERROR', { field: 'to' });
    const days = food.span(from, to);
    if (days < 1 || days > food.MAX_DAYS) throw new Fail('VALIDATION_ERROR', { field: 'to', max_days: food.MAX_DAYS });
    return ok(await food.diary(pool, who.accountId, from, to, lang));
  }

  if (path === '/v1/me/favorites') {
    only('GET');
    if (!who.accountId) throw new Fail('AUTH_REQUIRED');
    const rows = (await pool.query(
      `SELECT r.id, r.slug, r.cuisine, r.minutes, r.level, r.kcal, r.protein_g, r.carbs_g, r.fat_g, r.servings, r.image, r.allergens, r.name, r.published, r.updated_at,
              c.id AS category_id, c.slug AS category_slug, c.name AS category_name, f.created_at AS saved_at
         FROM kitchen.favorite f JOIN kitchen.recipe r ON r.id = f.recipe_id JOIN kitchen.category c ON c.id = r.category_id
        WHERE f.account_id = $1 AND r.published ORDER BY f.created_at DESC`, [who.accountId])).rows;
    const all = new Set(rows.map(r => r.id));
    return ok({ items: rows.map(r => ({ ...summary(r, lang, all), saved_at: r.saved_at })) });
  }
  m = path.match(/^\/v1\/me\/favorites\/([0-9a-f-]{36})$/);
  if (m) {
    only('PUT', 'DELETE');
    if (!who.accountId) throw new Fail('AUTH_REQUIRED');
    if (!UUID.test(m[1])) throw new Fail('VALIDATION_ERROR', { field: 'recipe_id' });
    if (method === 'PUT') {
      const exists = await pool.query('SELECT 1 FROM kitchen.recipe WHERE id = $1 AND published', [m[1]]);
      if (!exists.rowCount) throw new Fail('NOT_FOUND');
      await pool.query('INSERT INTO kitchen.favorite (account_id, recipe_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [who.accountId, m[1]]);
    } else {
      await pool.query('DELETE FROM kitchen.favorite WHERE account_id = $1 AND recipe_id = $2', [who.accountId, m[1]]);
    }
    return ok(null, 204);
  }

  if (path === '/v1/admin/recipes') { only('GET'); requireRole(who, ADMIN_VIEW); return recipes(url, lang, who, true); }
  m = path.match(/^\/v1\/admin\/recipes\/([0-9a-f-]{36})$/);
  if (m) {
    only('GET', 'PATCH');
    if (!UUID.test(m[1])) throw new Fail('VALIDATION_ERROR', { field: 'recipe_id' });
    if (method === 'GET') {
      requireRole(who, ADMIN_VIEW);
      const recipe = await recipeDetail(pool, m[1], lang, null, true);
      if (!recipe) throw new Fail('NOT_FOUND');
      return ok(recipe);
    }
    requireRole(who, ADMIN_PUBLISH);
    const body = await readJson(req);
    if (Object.keys(body).length !== 1 || typeof body.published !== 'boolean') throw new Fail('VALIDATION_ERROR', { field: 'published' });
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const updated = await db.query(
        `UPDATE kitchen.recipe SET published = $2, published_at = CASE WHEN $2 THEN now() ELSE published_at END, updated_at = now()
          WHERE id = $1 RETURNING id`, [m[1], body.published]);
      if (!updated.rowCount) { await db.query('ROLLBACK'); throw new Fail('NOT_FOUND'); }
      await db.query(
        `INSERT INTO kitchen.audit_log (id, actor_id, action, object_type, object_id, details, request_id)
         VALUES ($1, $2, $3, 'recipe', $4, $5, $6)`,
        [uuidv7(), who.staffId, body.published ? 'recipe.publish' : 'recipe.unpublish', m[1], { roles: who.roles }, requestId]);
      await db.query('COMMIT');
    } catch (err) {
      await db.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      db.release();
    }
    return ok(await recipeDetail(pool, m[1], lang, null, true));
  }
  throw new Fail('NOT_FOUND');
}

function send(res: ServerResponse, requestId: string, lang: Lang, outcome: Outcome): void {
  const headers: Record<string, string> = {
    'X-Request-Id': requestId, 'Cache-Control': 'no-store', Vary: 'Accept-Language', 'Content-Language': lang,
  };
  if (outcome.status === 204) { res.writeHead(204, headers).end(); return; }
  headers['Content-Type'] = 'application/json';
  res.writeHead(outcome.status, headers).end(JSON.stringify(outcome.body));
}

function failure(code: ErrorCode, lang: Lang, requestId: string, details: Record<string, unknown> = {}): Outcome {
  const e = ERRORS[code];
  return { status: e.status, body: { error: { code, message: e.message[lang], details, request_id: requestId, retryable: e.retryable } } };
}

const server = http.createServer(async (req, res) => {
  const incoming = header(req, 'x-request-id');
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : uuidv7();
  const lang = negotiate(req.headers['accept-language']);
  let outcome: Outcome;
  try {
    outcome = await route(req, new URL(req.url ?? '/', 'http://localhost'), lang, requestId);
  } catch (err) {
    if (err instanceof Fail) outcome = failure(err.code, lang, requestId, err.details);
    else {
      console.error(JSON.stringify({ level: 'error', request_id: requestId, error: err instanceof Error ? err.message : 'unknown' }));
      const code = String((err as { code?: unknown })?.code ?? '');
      const down = /^(08|53|57)/.test(code) || ['ECONNREFUSED', 'ETIMEDOUT'].includes(code) || /timeout|terminated/i.test(String(err));
      outcome = failure(down ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR', lang, requestId);
    }
  }
  send(res, requestId, lang, outcome);
});

const port = Number(process.env.PORT ?? 3200);
server.listen(port, () => console.log(JSON.stringify({ level: 'info', msg: 'kitchen listening', port })));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => pool.end().finally(() => process.exit(0))));
}
