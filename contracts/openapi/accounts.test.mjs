import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const spec = JSON.parse(readFileSync(new URL('./accounts.json', import.meta.url)));
const schemas = spec.components.schemas;
const op = path => spec.paths[path].post;

function resolve(node) {
  for (const ref of JSON.stringify(node).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)) {
    assert.ok(schemas[ref[1]], ref[1]);
  }
}

test('every $ref resolves', () => resolve(spec));

test('field names are snake_case', () => {
  const names = [];
  const walk = node => {
    if (node && typeof node === 'object') {
      if (node.properties) names.push(...Object.keys(node.properties));
      Object.values(node).forEach(walk);
    }
  };
  walk(schemas);
  for (const name of names) assert.match(name, /^[a-z][a-z0-9_]*$/, name);
});

test('phone pattern accepts only normalised Uzbek numbers', () => {
  const phone = new RegExp(schemas.OtpRequest.properties.phone.pattern);
  assert.ok(phone.test('+998901234567'));
  for (const bad of ['901234567', '+99890123456', '+9989012345678', '+99890123456x']) assert.equal(phone.test(bad), false);
  assert.match('012345', new RegExp(schemas.OtpVerify.properties.code.pattern));
});

test('the challenge never carries the code or account existence', () => {
  assert.deepEqual(Object.keys(schemas.OtpChallenge.properties).sort(), ['challenge_id', 'expires_in_seconds', 'resend_after_seconds']);
});

test('commands with effects require Idempotency-Key and declare 422 conflict', () => {
  for (const path of ['/v1/auth/otp', '/v1/auth/otp/verify']) {
    assert.ok(op(path).parameters.some(p => p.name === 'Idempotency-Key' && p.in === 'header' && p.required));
    assert.ok(op(path).responses['422']);
    assert.equal(op(path).responses['409'], undefined);
  }
});

test('every 429 that is retryable carries Retry-After; verify declares its 429', () => {
  assert.ok(op('/v1/auth/otp').responses['429'].headers['Retry-After']);
  assert.ok(op('/v1/auth/otp/verify').responses['429']);
});

test('error envelope has code, message, details, request_id and retryable', () => {
  const inner = schemas.Error.properties.error;
  assert.deepEqual([...inner.required].sort(), ['code', 'details', 'message', 'request_id', 'retryable']);
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [status, response] of Object.values(item).flatMap(o => Object.entries(o.responses))) {
      if (Number(status) >= 400) {
        for (const code of response.content['application/json'].schema.properties.error.properties.code.enum) {
          assert.ok(inner.properties.code.enum.includes(code), `${path} ${status} ${code}`);
        }
      }
    }
  }
});
