import type { Pool, PoolClient } from 'pg';
import { Fail } from './http.ts';
import { isLocalized, LANGS, localize, type Lang } from './i18n.ts';

/**
 * Published app content (FR-ADM-04). Each key has versions: at most one draft and one published.
 * Publishing retires the previous version; rolling back publishes a copy of an older version.
 * The app reads only the published version, localised to one language.
 */
export const KEYS = ['home', 'device_card', 'app_config'] as const;
export type Key = (typeof KEYS)[number];
const SEMVER = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const REQUIRED: Record<Key, string[]> = {
  home: ['greeting', 'banners', 'sections'],
  device_card: ['title', 'subtitle', 'features', 'faq', 'consent', 'cities'],
  app_config: ['min_version', 'maintenance', 'flags'],
};

/** Shape checks per key, and every localised text must have uz, ru and en (quality check by language). */
export function validate(key: Key, body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail('VALIDATION_ERROR', { field: 'body' });
  const doc = body as Record<string, any>;
  const missing = REQUIRED[key].find(f => !(f in doc));
  if (missing) throw new Fail('VALIDATION_ERROR', { field: missing });
  if (JSON.stringify(doc).length > 65536) throw new Fail('VALIDATION_ERROR', { field: 'body' });
  if (key === 'app_config') {
    if (!SEMVER.test(doc.min_version?.ios ?? '') || !SEMVER.test(doc.min_version?.android ?? '')) throw new Fail('VALIDATION_ERROR', { field: 'min_version' });
    if (typeof doc.maintenance?.active !== 'boolean') throw new Fail('VALIDATION_ERROR', { field: 'maintenance.active' });
    if (!doc.flags || typeof doc.flags !== 'object' || !Object.values(doc.flags).every(v => typeof v === 'boolean')) throw new Fail('VALIDATION_ERROR', { field: 'flags' });
  }
  if (key === 'device_card') {
    if (typeof doc.consent?.text_version !== 'string' || !/^v\d+(\.\d+)?$/.test(doc.consent.text_version)) throw new Fail('VALIDATION_ERROR', { field: 'consent.text_version' });
    if (!Array.isArray(doc.cities) || !doc.cities.length || !doc.cities.every((c: unknown) => typeof c === 'string' && c.length <= 40)) throw new Fail('VALIDATION_ERROR', { field: 'cities' });
  }
  if (key === 'home' && (!Array.isArray(doc.banners) || !Array.isArray(doc.sections))) throw new Fail('VALIDATION_ERROR', { field: 'banners' });
  const walk = (node: unknown, path: string) => {
    if (Array.isArray(node)) { node.forEach((n, i) => walk(n, `${path}[${i}]`)); return; }
    if (!node || typeof node !== 'object') return;
    if (isLocalized(node)) {
      const t = node as Record<string, unknown>;
      const lang = LANGS.find(l => typeof t[l] !== 'string' || !(t[l] as string).trim());
      if (lang) throw new Fail('TRANSLATION_MISSING', { field: path, lang });
      return;
    }
    for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
  };
  walk(doc, '');
  return doc;
}

export async function published(pool: Pool, key: Key, lang: Lang) {
  const row = (await pool.query(`SELECT version, body, published_at FROM operations.cms_document WHERE key = $1 AND status = 'published'`, [key])).rows[0];
  if (!row) throw new Fail('NOT_FOUND');
  return { key, version: row.version, published_at: row.published_at, content: localize(row.body, lang) };
}

export async function versions(pool: Pool, key: Key) {
  const rows = (await pool.query(
    `SELECT version, status, body, created_by, published_by, created_at, published_at FROM operations.cms_document
      WHERE key = $1 ORDER BY version DESC LIMIT 20`, [key])).rows;
  return {
    key,
    draft: rows.find(r => r.status === 'draft') ?? null,
    published: rows.find(r => r.status === 'published') ?? null,
    history: rows.map(({ body: _b, ...r }) => r),
  };
}

const nextVersion = async (db: PoolClient, key: Key) =>
  Number((await db.query('SELECT coalesce(max(version), 0) + 1 AS v FROM operations.cms_document WHERE key = $1', [key])).rows[0].v);

/** Creates or replaces the draft. base_version must match the current draft (or published, if no draft). */
export async function saveDraft(db: PoolClient, key: Key, body: unknown, baseVersion: number, actor: string) {
  const doc = validate(key, body);
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['cms:' + key]);
  const current = (await db.query(
    `SELECT version, status FROM operations.cms_document WHERE key = $1 AND status IN ('draft', 'published')
      ORDER BY (status = 'draft') DESC LIMIT 1`, [key])).rows[0];
  if ((current?.version ?? 0) !== baseVersion) throw new Fail('VERSION_CONFLICT', { current_version: current?.version ?? 0 });
  if (current?.status === 'draft') {
    await db.query(`UPDATE operations.cms_document SET body = $3, created_by = $4, created_at = now() WHERE key = $1 AND version = $2`,
      [key, current.version, JSON.stringify(doc), actor]);
    return current.version as number;
  }
  const v = await nextVersion(db, key);
  await db.query(`INSERT INTO operations.cms_document (key, version, status, body, created_by) VALUES ($1, $2, 'draft', $3, $4)`,
    [key, v, JSON.stringify(doc), actor]);
  return v;
}

/** Publishes the draft (or, for a rollback, a copy of an older version) and retires the previous one. */
export async function publish(db: PoolClient, key: Key, actor: string, fromVersion?: number) {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['cms:' + key]);
  let version: number;
  if (fromVersion === undefined) {
    const draft = (await db.query(`SELECT version FROM operations.cms_document WHERE key = $1 AND status = 'draft'`, [key])).rows[0];
    if (!draft) throw new Fail('NO_DRAFT');
    version = draft.version;
  } else {
    const old = (await db.query('SELECT body, status FROM operations.cms_document WHERE key = $1 AND version = $2', [key, fromVersion])).rows[0];
    if (!old) throw new Fail('NOT_FOUND');
    if (old.status === 'published') return fromVersion;
    version = await nextVersion(db, key);
    await db.query(`INSERT INTO operations.cms_document (key, version, status, body, created_by) VALUES ($1, $2, 'retired', $3, $4)`,
      [key, version, JSON.stringify(old.body), actor]);
  }
  await db.query(`UPDATE operations.cms_document SET status = 'retired' WHERE key = $1 AND status = 'published'`, [key]);
  await db.query(`UPDATE operations.cms_document SET status = 'published', published_by = $3, published_at = now() WHERE key = $1 AND version = $2`,
    [key, version, actor]);
  return version;
}
