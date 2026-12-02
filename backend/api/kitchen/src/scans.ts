import { createHash } from 'node:crypto';
import type pg from 'pg';
import type { Lang } from './i18n.ts';

/**
 * Product scan for a customer: Kitchen sends the photo and its product vocabulary to AI Core, which owns
 * the model, the quota and the cost; Kitchen turns the recognised slugs back into catalog products.
 * The client's Idempotency-Key becomes the AI call id, scoped to the account, so a retried upload is
 * answered from AI Core's stored result and is not charged or counted twice.
 */
export type AiAnswer = { status: number; body: any };

export function callId(accountId: string, key: string | undefined): string {
  const h = createHash('sha256').update(`scan:${accountId}:${key ?? crypto.randomUUID()}`).digest('hex');
  // Shaped as a UUID (version nibble 5, RFC 4122 variant) so AI Core accepts it.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function vocabulary(db: pg.Pool, lang: Lang): Promise<{ slug: string; name: string }[]> {
  const rows = (await db.query('SELECT slug, name FROM kitchen.product WHERE NOT pantry_staple ORDER BY slug')).rows;
  return rows.map(r => ({ slug: r.slug, name: r.name[lang] ?? r.name.uz }));
}

export async function askAi(aiUrl: string, token: string, requestId: string, lang: Lang, payload: unknown, timeoutMs: number): Promise<AiAnswer> {
  const r = await fetch(`${aiUrl}/internal/v1/vision/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Internal-Token': token, 'X-Request-Id': requestId, 'Accept-Language': lang },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

export async function productsBySlug(db: pg.Pool, slugs: string[], lang: Lang) {
  if (!slugs.length) return new Map<string, { id: string; slug: string; name: string; icon: string }>();
  const rows = (await db.query('SELECT id, slug, icon, name FROM kitchen.product WHERE slug = ANY($1)', [slugs])).rows;
  return new Map(rows.map(r => [r.slug as string, { id: r.id, slug: r.slug, name: r.name[lang] ?? r.name.uz, icon: r.icon }]));
}
