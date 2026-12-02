#!/usr/bin/env node
// Prints the current 6-digit TOTP (SHA-1, 30 s) for a base32 secret — for local dev staff users.
// Usage: node infra/dev/totp.mjs [SECRET | ENV_NAME]   (default ENV_NAME: STAFF_ADMIN_DEV_TOTP_SECRET in .env)
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

let secret = process.argv[2] ?? 'STAFF_ADMIN_DEV_TOTP_SECRET';
if (/^STAFF_[A-Z0-9_]+$/.test(secret)) {
  const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
  secret = env.match(new RegExp(`^${secret}=(.+)$`, 'm'))?.[1];
}
if (!secret) throw new Error('no secret: pass a base32 secret or the name of a .env variable');

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
let bits = '';
for (const ch of secret.replace(/[\s=]/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));

const counter = Buffer.alloc(8);
counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
const h = createHmac('sha1', key).update(counter).digest();
const o = h[h.length - 1] & 0xf;
const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
const left = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`${code}  (${left}s left)`);
