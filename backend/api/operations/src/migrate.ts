// Migration job: applies migrations/*.sql in order, once each, as the schema owner.
// Run before the service starts (Compose one-shot service now, Kubernetes Job later).
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

const dir = new URL('../migrations/', import.meta.url);
const appRole = process.env.OPERATIONS_APP_ROLE;
const client = new pg.Client();
await client.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(104825)');
  await client.query('CREATE SCHEMA IF NOT EXISTS operations');
  await client.query('CREATE TABLE IF NOT EXISTS operations.schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await client.query('SELECT name FROM operations.schema_migration')).rows.map(r => r.name));
  for (const name of (await readdir(dir)).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()) {
    if (done.has(name)) continue;
    await client.query(await readFile(new URL(name, dir), 'utf8'));
    await client.query('INSERT INTO operations.schema_migration(name) VALUES ($1)', [name]);
    console.log('applied', name);
  }
  if (appRole) {
    const role = client.escapeIdentifier(appRole);
    await client.query(`GRANT USAGE ON SCHEMA operations TO ${role}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA operations TO ${role}`);
    await client.query(`REVOKE ALL ON operations.schema_migration FROM ${role}`);
  }
  await client.query('COMMIT');
} catch (err) {
  await client.query('ROLLBACK');
  throw err;
} finally {
  await client.end();
}
