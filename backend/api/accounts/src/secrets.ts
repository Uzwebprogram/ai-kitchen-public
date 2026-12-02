import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, sign, timingSafeEqual, type KeyObject } from 'node:crypto';
import { uuidv7 } from './ids.ts';

export function hmac(secret: string, purpose: string, value: string): string {
  return createHmac('sha256', secret).update(purpose).update('\0').update(value).digest('hex');
}

/**
 * Seals a replayable response with a key derived from the server secret AND the
 * client's Idempotency-Key. The key itself is stored only as an HMAC, so neither a
 * database dump nor the secret alone can recover tokens from the replay cache.
 */
export function seal(secret: string, idempotencyKey: string, plaintext: string): Buffer {
  const key = createHmac('sha256', secret).update('idempotency-seal\0' + idempotencyKey).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function unseal(secret: string, idempotencyKey: string, sealed: Buffer): string {
  const key = createHmac('sha256', secret).update('idempotency-seal\0' + idempotencyKey).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
}

export type TicketClaims = { sub: string; device_id: string; amr: string[] };

/** Compact ES256 JWS that the Keycloak `accounts-login-ticket` authenticator accepts once. */
export function loginTicket(key: KeyObject, issuer: string, audience: string, lifetime: number, claims: TicketClaims): string {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = b64({ alg: 'ES256', typ: 'login-ticket+jwt' }) + '.' +
    b64({ iss: issuer, aud: audience, jti: uuidv7(), iat: now, exp: now + lifetime, ...claims });
  const signature = sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' });
  return input + '.' + signature.toString('base64url');
}

/** Constant-time comparison for the shared internal token. */
export function sameSecret(given: string, want: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(want).digest();
  return timingSafeEqual(a, b) && given.length === want.length;
}
