import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const spec = JSON.parse(readFileSync(new URL('./operations.json', import.meta.url)));
const schemas = spec.components.schemas;

test('every $ref resolves', () => {
  for (const m of JSON.stringify(spec).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)) assert.ok(schemas[m[1]], m[1]);
});

test('field names are snake_case', () => {
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.properties) for (const k of Object.keys(node.properties)) assert.match(k, /^[a-z][a-z0-9_]*$/, k);
    Object.values(node).forEach(walk);
  };
  walk(schemas);
});

test('me routes need a customer token, admin routes a staff token', () => {
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const op of Object.values(item)) {
      if (path.startsWith('/v1/me/')) assert.deepEqual(op.security, [{ customer: [] }], path);
      if (path.startsWith('/v1/admin/')) assert.deepEqual(op.security, [{ staff: [] }], path);
    }
  }
});

test('error codes used by responses exist in the envelope', () => {
  const all = schemas.Error.properties.error.properties.code.enum;
  for (const item of Object.values(spec.paths)) for (const op of Object.values(item)) {
    for (const [status, r] of Object.entries(op.responses)) {
      if (Number(status) < 400) continue;
      for (const code of r.content['application/json'].schema.properties.error.properties.code.enum) assert.ok(all.includes(code), code);
    }
  }
});

test('POST commands take an Idempotency-Key', () => {
  for (const [path, item] of Object.entries(spec.paths)) {
    if (!item.post || item.post['x-idempotent']) continue; // naturally idempotent (mark read)
    assert.ok(item.post.parameters?.some(p => p.name === 'Idempotency-Key' && p.required), path);
  }
});

test('every error code of the service is documented', async () => {
  const { ERRORS } = await import('../../backend/api/operations/src/i18n.ts');
  const all = schemas.Error.properties.error.properties.code.enum;
  for (const code of Object.keys(ERRORS)) assert.ok(all.includes(code), code);
});

test('the starter content passes the service validation', async () => {
  const { validate, KEYS } = await import('../../backend/api/operations/src/content.ts');
  const docs = JSON.parse(readFileSync(new URL('../../backend/api/operations/seed/cms.json', import.meta.url)));
  for (const key of KEYS) validate(key, docs[key]);
});
