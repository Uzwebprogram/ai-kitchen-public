import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const spec = JSON.parse(readFileSync(new URL('./live.json', import.meta.url)));
const schemas = spec.components.schemas;

test('every $ref resolves', () => {
  for (const m of JSON.stringify(spec).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)) assert.ok(schemas[m[1]], m[1]);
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

test('every error code of the Live Gateway is documented', () => {
  const src = readFileSync(new URL('../../backend/live/live-gateway/i18n.go', import.meta.url), 'utf8');
  const codes = [...src.matchAll(/^\s+"([A-Z_]+)":\s+\{\d{3},/gm)].map(m => m[1]);
  assert.ok(codes.length >= 8, 'parsed the error table');
  const all = schemas.Error.properties.error.properties.code.enum;
  for (const code of codes) assert.ok(all.includes(code), code);
});

test('the ticket needs a customer token; the stream needs only the ticket', () => {
  assert.deepEqual(spec.paths['/v1/live/tickets'].post.security, [{ customer: [] }]);
  assert.deepEqual(spec.paths['/v1/live/ws'].get.security, []);
});
