import { createPublicKey, verify, type KeyObject } from 'node:crypto';

export type Claims = {
  sub: string; iss: string; aud?: string | string[]; exp: number; iat?: number; nbf?: number; typ?: string;
  azp?: string; device_id?: string; realm_access?: { roles?: string[] }; [k: string]: unknown;
};
export class InvalidToken extends Error {}

/**
 * Verifies Keycloak access tokens (RS256) against the realm JWKS. Keys are cached and refetched
 * when an unknown kid shows up (key rotation), at most once per 10 s per realm.
 */
export class Jwks {
  private readonly keys = new Map<string, Map<string, KeyObject>>();
  private readonly fetchedAt = new Map<string, number>();
  private readonly baseUrl: string;
  constructor(baseUrl: string) { this.baseUrl = baseUrl; }

  private async load(realm: string): Promise<void> {
    const last = this.fetchedAt.get(realm) ?? 0;
    if (Date.now() - last < 10_000 && this.keys.has(realm)) return;
    this.fetchedAt.set(realm, Date.now());
    const r = await fetch(`${this.baseUrl}/realms/${encodeURIComponent(realm)}/protocol/openid-connect/certs`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`jwks ${r.status}`);
    const body = await r.json() as { keys: Record<string, any>[] };
    const map = new Map<string, KeyObject>();
    for (const jwk of body.keys) {
      if (jwk.kty === 'RSA' && jwk.use !== 'enc' && (!jwk.alg || jwk.alg === 'RS256') && typeof jwk.kid === 'string') {
        map.set(jwk.kid, createPublicKey({ key: jwk as any, format: 'jwk' }));
      }
    }
    this.keys.set(realm, map);
  }

  async key(realm: string, kid: string): Promise<KeyObject> {
    let found = this.keys.get(realm)?.get(kid);
    if (!found) { await this.load(realm); found = this.keys.get(realm)?.get(kid); }
    if (!found) throw new InvalidToken('unknown kid');
    return found;
  }
}

export async function verifyToken(jwks: Jwks, token: string, realm: string, issuer: string, audience: string): Promise<Claims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new InvalidToken('format');
  let header: { alg?: string; kid?: string };
  let claims: Claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  } catch {
    throw new InvalidToken('format');
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new InvalidToken('alg');
  const key = await jwks.key(realm, header.kid);
  if (!verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'))) {
    throw new InvalidToken('signature');
  }
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== issuer) throw new InvalidToken('issuer');
  if (![claims.aud].flat().includes(audience)) throw new InvalidToken('audience');
  if (typeof claims.exp !== 'number' || claims.exp < now - 5) throw new InvalidToken('expired');
  if (typeof claims.nbf === 'number' && claims.nbf > now + 5) throw new InvalidToken('not yet valid');
  if (claims.typ !== undefined && claims.typ !== 'Bearer') throw new InvalidToken('type');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new InvalidToken('subject');
  return claims;
}
