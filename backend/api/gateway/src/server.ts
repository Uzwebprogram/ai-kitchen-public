import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createClient } from 'redis';
import { loadConfig } from './config.ts';
import { ERRORS, negotiate, type ErrorCode, type Lang } from './i18n.ts';
import { uuidv7 } from './ids.ts';
import { InvalidToken, Jwks, verifyToken, type Claims } from './jwt.ts';

/**
 * Public REST entry point (/v1). Verifies Keycloak JWTs, applies rate limits, and forwards to the
 * owning service with the caller's identity in trusted headers. Services accept /v1 calls only
 * with the shared X-Internal-Token, so identity headers cannot be forged from outside.
 */
const config = loadConfig();
const jwks = new Jwks(config.keycloak.url);
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const STAFF_ROLES = /^[A-Z][A-Z_]{1,40}$/;

type Auth = 'none' | 'optional' | 'customer' | 'staff';
type Route = { prefix: RegExp; upstream: keyof typeof config.upstreams; auth: Auth };
const ROUTES: Route[] = [
  { prefix: /^\/v1\/auth\//, upstream: 'accounts', auth: 'none' },
  { prefix: /^\/v1\/me\/profile$/, upstream: 'accounts', auth: 'customer' },
  { prefix: /^\/v1\/admin\/users(\/|$)/, upstream: 'accounts', auth: 'staff' },
  { prefix: /^\/v1\/(catalog\/|recipes(\/|$))/, upstream: 'kitchen', auth: 'optional' },
  { prefix: /^\/v1\/me\/(favorites|cooking-sessions|nutrition)(\/|$)/, upstream: 'kitchen', auth: 'customer' },
  { prefix: /^\/v1\/scans$/, upstream: 'kitchen', auth: 'customer' },
  { prefix: /^\/v1\/admin\/recipes(\/|$)/, upstream: 'kitchen', auth: 'staff' },
  { prefix: /^\/v1\/plans$/, upstream: 'commerce', auth: 'none' },
  { prefix: /^\/v1\/me\/(subscription|purchases|bonus)(\/|$)/, upstream: 'commerce', auth: 'customer' },
  // Store callbacks: no user token; Commerce checks the provider signature over the raw body.
  { prefix: /^\/v1\/webhooks\/[a-z_]+$/, upstream: 'commerce', auth: 'none' },
  { prefix: /^\/v1\/admin\/commerce\//, upstream: 'commerce', auth: 'staff' },
  { prefix: /^\/v1\/content\/[a-z_]+$/, upstream: 'operations', auth: 'none' },
  { prefix: /^\/v1\/me\/(waitlist|tickets|notifications)(\/|$)/, upstream: 'operations', auth: 'customer' },
  { prefix: /^\/v1\/admin\/(content|tickets|waitlist|notifications)(\/|$)/, upstream: 'operations', auth: 'staff' },
  // Live Gateway: a single-use stream ticket for the owner of a cooking session; the stream itself goes to the Live Gateway.
  { prefix: /^\/v1\/live\/tickets$/, upstream: 'live', auth: 'customer' },
  // AI Core: only model configuration and usage reports for staff; AI calls themselves are internal.
  { prefix: /^\/v1\/admin\/ai\//, upstream: 'ai', auth: 'staff' },
];

// Request headers passed through to services; everything else (cookies, identity spoofing) is dropped.
const FORWARD = ['content-type', 'content-length', 'accept', 'accept-language', 'idempotency-key', 'user-agent', 'x-commerce-signature'];
// Response headers never copied back.
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer']);

const redis = config.redisUrl ? createClient({ url: config.redisUrl, socket: { reconnectStrategy: n => Math.min(n * 200, 3000), connectTimeout: 2000 } }) : null;
redis?.on('error', () => { /* logged by limit() when it matters */ });
redis?.connect().catch(() => {});

class Fail extends Error {
  readonly code: ErrorCode;
  readonly retryAfter?: number;
  constructor(code: ErrorCode, retryAfter?: number) { super(code); this.code = code; this.retryAfter = retryAfter; }
}

function clientIp(req: IncomingMessage): string {
  let ip = req.socket.remoteAddress ?? 'unknown';
  if (config.trustProxyHops > 0) {
    const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map(s => s.trim()).filter(Boolean);
    ip = chain[chain.length - config.trustProxyHops] ?? ip;
  }
  return ip;
}

/** Fixed one-minute windows in Redis. If Redis is down, requests pass (and we log): availability over strictness. */
async function limit(key: string, max: number): Promise<void> {
  if (!redis?.isReady) return;
  const window = Math.floor(Date.now() / 60000);
  try {
    const k = `rl:${key}:${window}`;
    const [count] = await redis.multi().incr(k).expire(k, 70).exec() as unknown as [number, number];
    if (Number(count) > max) throw new Fail('RATE_LIMITED', Math.max(1, 60 - Math.floor((Date.now() / 1000) % 60)));
  } catch (err) {
    if (err instanceof Fail) throw err;
    console.error(JSON.stringify({ level: 'warn', msg: 'rate limit skipped', error: String(err) }));
  }
}

async function authenticate(req: IncomingMessage, auth: Auth): Promise<Record<string, string>> {
  const raw = req.headers.authorization;
  const token = typeof raw === 'string' && raw.startsWith('Bearer ') ? raw.slice(7).trim() : null;
  if (auth === 'none') return {};
  if (!token) {
    if (auth === 'optional') return {};
    throw new Fail('AUTH_REQUIRED');
  }
  const { issuerBase, customerRealm, staffRealm, customerAudience, staffAudience } = config.keycloak;
  const staff = auth === 'staff';
  const realm = staff ? staffRealm : customerRealm;
  let claims: Claims;
  try {
    claims = await verifyToken(jwks, token, realm, `${issuerBase}/realms/${realm}`, staff ? staffAudience : customerAudience);
  } catch (err) {
    if (err instanceof InvalidToken) throw new Fail('AUTH_INVALID_TOKEN');
    throw err; // JWKS unreachable: 503
  }
  await limit('sub:' + claims.sub, config.rateLimit.perSubjectPerMinute);
  if (staff) {
    const roles = (claims.realm_access?.roles ?? []).filter(r => STAFF_ROLES.test(r));
    if (!roles.length) throw new Fail('FORBIDDEN');
    return { 'x-staff-id': claims.sub, 'x-staff-roles': roles.join(',') };
  }
  return { 'x-account-id': claims.sub, ...(typeof claims.device_id === 'string' ? { 'x-device-id': claims.device_id } : {}) };
}

function cors(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !config.corsOrigins.includes(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin, Accept-Language');
  res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After, Content-Language');
  return true;
}

function proxy(req: IncomingMessage, res: ServerResponse, route: Route, identity: Record<string, string>, requestId: string, lang: Lang): Promise<void> {
  const target = new URL(req.url ?? '/', config.upstreams[route.upstream]);
  const headers: Record<string, string> = { 'x-internal-token': config.internalToken, 'x-request-id': requestId, ...identity };
  for (const name of FORWARD) {
    const v = req.headers[name];
    if (typeof v === 'string') headers[name] = v;
  }
  const prior = req.headers['x-forwarded-for'];
  headers['x-forwarded-for'] = [typeof prior === 'string' && config.trustProxyHops > 0 ? prior : null, req.socket.remoteAddress].filter(Boolean).join(', ');
  return new Promise(resolve => {
    const upstream = http.request(target, { method: req.method, headers, timeout: config.upstreamTimeoutMs }, up => {
      for (const [k, v] of Object.entries(up.headers)) if (v !== undefined && !HOP.has(k)) res.setHeader(k, v);
      res.setHeader('X-Request-Id', requestId);
      res.writeHead(up.statusCode ?? 502);
      up.pipe(res);
      up.on('end', resolve);
      up.on('error', () => { res.destroy(); resolve(); });
    });
    upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
    upstream.on('error', err => {
      console.error(JSON.stringify({ level: 'error', request_id: requestId, upstream: route.upstream, error: err.message }));
      if (!res.headersSent) fail(res, requestId, lang, new Fail('SERVICE_UNAVAILABLE'));
      else res.destroy();
      resolve();
    });
    req.pipe(upstream);
  });
}

function fail(res: ServerResponse, requestId: string, lang: Lang, f: Fail): void {
  const e = ERRORS[f.code];
  const headers: Record<string, string> = {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Request-Id': requestId, 'Content-Language': lang,
  };
  const details: Record<string, unknown> = {};
  if (f.retryAfter !== undefined) { headers['Retry-After'] = String(f.retryAfter); details.retry_after_seconds = f.retryAfter; }
  if (f.code === 'AUTH_REQUIRED' || f.code === 'AUTH_INVALID_TOKEN') headers['WWW-Authenticate'] = 'Bearer';
  res.writeHead(e.status, headers).end(JSON.stringify({
    error: { code: f.code, message: e.message[lang], details, request_id: requestId, retryable: e.retryable },
  }));
}

const server = http.createServer(async (req, res) => {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : uuidv7();
  const lang = negotiate(req.headers['accept-language']);
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (path === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}'); return; }
  const allowed = cors(req, res);
  if (req.method === 'OPTIONS') {
    if (allowed) {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept-Language, Idempotency-Key, X-Request-Id');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    res.writeHead(allowed ? 204 : 403).end();
    return;
  }
  try {
    const route = ROUTES.find(r => r.prefix.test(path));
    if (!route || path.includes('..')) throw new Fail('NOT_FOUND');
    await limit('ip:' + clientIp(req), config.rateLimit.perIpPerMinute);
    const identity = await authenticate(req, route.auth);
    if (!config.upstreams[route.upstream]) throw new Fail('SERVICE_UNAVAILABLE');
    await proxy(req, res, route, identity, requestId, lang);
  } catch (err) {
    if (!(err instanceof Fail)) console.error(JSON.stringify({ level: 'error', request_id: requestId, error: String(err) }));
    if (!res.headersSent) fail(res, requestId, lang, err instanceof Fail ? err : new Fail('SERVICE_UNAVAILABLE'));
  }
});

server.listen(config.port, () => console.log(JSON.stringify({ level: 'info', msg: 'gateway listening', port: config.port })));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => { void redis?.quit().catch(() => {}); process.exit(0); }));
}
