import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const spec = JSON.parse(readFileSync(new URL('./ai.json', import.meta.url)));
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

test('only staff admin routes are public; AI calls stay internal', () => {
  for (const [path, item] of Object.entries(spec.paths)) {
    assert.match(path, /^\/v1\/admin\/ai\//, path);
    for (const op of Object.values(item)) assert.deepEqual(op.security, [{ staff: [] }], path);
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

test('every error code of the service is documented', () => {
  // errors.py is plain data; read the keys of its ERRORS dict without running Python.
  const src = readFileSync(new URL('../../backend/ai/ai-core/app/errors.py', import.meta.url), 'utf8');
  const codes = [...src.matchAll(/^\s+"([A-Z_]+)": \(\d{3},/gm)].map(m => m[1]);
  assert.ok(codes.length >= 10, 'parsed the error table');
  const all = schemas.Error.properties.error.properties.code.enum;
  for (const code of codes) assert.ok(all.includes(code), code);
});

test('the seeded configurations carry a prompt in every language and a tariff', () => {
  const docs = JSON.parse(readFileSync(new URL('../../backend/ai/ai-core/seed/configs.json', import.meta.url)));
  assert.deepEqual(Object.keys(docs).sort(), schemas.ModelConfig.properties.feature.enum.slice().sort());
  for (const doc of Object.values(docs)) {
    for (const lang of ['uz', 'ru', 'en']) assert.ok(doc.prompt.system[lang]?.trim(), lang);
    assert.equal(typeof doc.pricing.version, 'string');
  }
});
