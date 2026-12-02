// Publishes the starter app content (version 1) for any key that has no document yet. Idempotent.
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { validate, KEYS } from './content.ts';

const docs = JSON.parse(await readFile(new URL('../seed/cms.json', import.meta.url), 'utf8'));
const client = new pg.Client();
await client.connect();
try {
  for (const key of KEYS) {
    const body = validate(key, docs[key]);
    const r = await client.query(
      `INSERT INTO operations.cms_document (key, version, status, body, published_at)
       SELECT $1, 1, 'published', $2, now() WHERE NOT EXISTS (SELECT 1 FROM operations.cms_document WHERE key = $1)`,
      [key, JSON.stringify(body)]);
    if (r.rowCount) console.log('seeded', key);
  }
} finally {
  await client.end();
}
