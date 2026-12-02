// Integration test on real PostgreSQL and a real Keycloak with the realms from infra/keycloak.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { claims, client, KEYCLOAK_URL, phone, startService, wait, type Reply } from './helpers.ts';

let service: Awaited<ReturnType<typeof startService>>;
let post: ReturnType<typeof client>;
const db = new pg.Pool();
const device = randomUUID();

before(async () => { service = await startService(); post = client(service.url); });
after(async () => { service.stop(); await db.end(); });

const otp = (p: string, key?: string | null) => post('/v1/auth/otp', { phone: p, purpose: 'login' }, key);
const verify = (id: string, code = '012345', key?: string | null) =>
  post('/v1/auth/otp/verify', { challenge_id: id, code, device_id: device }, key);

function isError(r: Reply, status: number, code: string, retryable: boolean) {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.error.code, code);
  assert.equal(r.body.error.retryable, retryable);
  assert.equal(typeof r.body.error.message, 'string');
  assert.equal(r.body.error.request_id, r.headers.get('x-request-id'));
  assert.equal(typeof r.body.error.details, 'object');
}

test('OTP request: snake_case, replay, 422 conflict, consistent Retry-After', async () => {
  const mobile = phone(), key = randomUUID();
  const first = await otp(mobile, key);
  assert.equal(first.status, 202);
  assert.deepEqual(Object.keys(first.body).sort(), ['challenge_id', 'expires_in_seconds', 'resend_after_seconds']);
  assert.match(first.body.challenge_id, /^[0-9a-f]{8}-[0-9a-f]{4}-7/, 'UUID v7');
  assert.deepEqual((await otp(mobile, key)).body, first.body);
  isError(await otp(phone(), key), 422, 'IDEMPOTENCY_CONFLICT', false);

  const limited = await otp(mobile);
  isError(limited, 429, 'RATE_LIMITED', true);
  const retryAfter = Number(limited.headers.get('retry-after'));
  assert.equal(limited.body.error.details.retry_after_seconds, retryAfter);
  assert.ok(retryAfter >= 1 && retryAfter <= first.body.resend_after_seconds, `Retry-After ${retryAfter}`);
  // A retryable 429 is not cached: the same key works once the delay has passed.
  const retryKey = randomUUID();
  isError(await otp(mobile, retryKey), 429, 'RATE_LIMITED', true);
  await wait(retryAfter * 1000 + 100);
  assert.equal((await otp(mobile, retryKey)).status, 202);
});

test('Validation errors use the envelope and echo X-Request-Id', async () => {
  const r = await post('/v1/auth/otp', { phone: '901234567', purpose: 'login' }, randomUUID(), { 'X-Request-Id': 'test-request-0001' });
  isError(r, 400, 'VALIDATION_ERROR', false);
  assert.equal(r.body.error.request_id, 'test-request-0001');
  isError(await post('/v1/auth/otp', { phone: phone(), purpose: 'login' }, null), 400, 'VALIDATION_ERROR', false);
  isError(await post('/v1/auth/otp', { phone: phone(), purpose: 'reset' }), 400, 'VALIDATION_ERROR', false);
});

test('Verify: one winner under concurrency, Keycloak JWT, sealed replay, same account next time', async () => {
  const mobile = phone();
  const id = (await otp(mobile)).body.challenge_id;
  const keys = [randomUUID(), randomUUID()];
  const both = await Promise.all(keys.map(k => verify(id, '012345', k)));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 401]);
  const winner = both.findIndex(r => r.status === 200);
  const session = both[winner].body;
  assert.equal(session.token_type, 'Bearer');
  assert.equal(session.expires_in_seconds, 300);
  assert.equal(session.is_new_account, true);

  const access = claims(session.access_token);
  assert.equal(access.iss, `${KEYCLOAK_URL}/realms/customers`);
  assert.equal(access.sub, session.account_id, 'Keycloak sub is the Accounts account_id');
  assert.equal(access.exp - access.iat, 300);
  assert.equal(access.device_id, device);
  assert.equal(access.login_method, 'sms');
  assert.ok([access.aud].flat().includes('ai-kitchen-api'));
  assert.equal(JSON.parse(Buffer.from(session.access_token.split('.')[0], 'base64url').toString()).alg, 'RS256');

  assert.deepEqual((await verify(id, '012345', keys[winner])).body, session, 'replay returns the same tokens');
  const stored = await db.query('SELECT body::text, sealed FROM accounts.idempotency_record');
  for (const row of stored.rows) {
    assert.ok(!row.body.includes(session.refresh_token) && !row.body.includes(session.access_token));
    if (row.sealed) assert.ok(!row.sealed.toString('latin1').includes(session.refresh_token.slice(0, 40)));
  }
  await wait(2100);
  const again = await verify((await otp(mobile)).body.challenge_id);
  assert.equal(again.status, 200);
  assert.equal(again.body.account_id, session.account_id);
  assert.equal(again.body.is_new_account, false);
});

test('Verify errors: expired, replaced, too many attempts', async () => {
  const expired = (await otp(phone())).body.challenge_id;
  await db.query("UPDATE accounts.otp_challenge SET expires_at = now() - interval '1 second' WHERE id = $1", [expired]);
  isError(await verify(expired), 401, 'AUTH_OTP_EXPIRED', false);

  const mobile = phone();
  const old = (await otp(mobile)).body.challenge_id;
  await wait(2100);
  const fresh = (await otp(mobile)).body.challenge_id;
  isError(await verify(old), 401, 'AUTH_INVALID_OTP', false);

  const wrong = await verify(fresh, '999999');
  isError(wrong, 401, 'AUTH_INVALID_OTP', false);
  assert.equal(wrong.body.error.details.attempts_remaining, 2);
  isError(await verify(fresh, '999998'), 401, 'AUTH_INVALID_OTP', false);
  isError(await verify(fresh, '999997'), 401, 'AUTH_INVALID_OTP', false);
  isError(await verify(fresh), 429, 'AUTH_TOO_MANY_ATTEMPTS', false);
});

test('Refresh rotates; reuse and logout invalidate', async () => {
  const session = (await verify((await otp(phone())).body.challenge_id)).body;
  const next = await post('/v1/auth/refresh', { refresh_token: session.refresh_token }, null);
  assert.equal(next.status, 200);
  assert.notEqual(next.body.refresh_token, session.refresh_token);
  assert.equal(claims(next.body.access_token).device_id, device, 'device binding survives refresh');
  isError(await post('/v1/auth/refresh', { refresh_token: session.refresh_token }, null), 401, 'AUTH_INVALID_REFRESH_TOKEN', false);

  const other = (await verify((await otp(phone())).body.challenge_id)).body;
  assert.equal((await post('/v1/auth/logout', { refresh_token: other.refresh_token }, null)).status, 204);
  assert.equal((await post('/v1/auth/logout', { refresh_token: other.refresh_token }, null)).status, 204, 'logout is idempotent');
  isError(await post('/v1/auth/refresh', { refresh_token: other.refresh_token }, null), 401, 'AUTH_INVALID_REFRESH_TOKEN', false);
});

test('Keycloak down: 503 retryable, the code is not consumed', async () => {
  const broken = await startService({ KEYCLOAK_URL: 'http://127.0.0.1:9' });
  try {
    const brokenPost = client(broken.url);
    const id = (await otp(phone())).body.challenge_id;
    const key = randomUUID();
    const down = await brokenPost('/v1/auth/otp/verify', { challenge_id: id, code: '012345', device_id: device }, key);
    isError(down, 503, 'SERVICE_UNAVAILABLE', true);
    const ok = await verify(id, '012345', key);
    assert.equal(ok.status, 200, 'same key and code succeed once Keycloak is back');
  } finally {
    broken.stop();
  }
});
