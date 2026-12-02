import { createPrivateKey, type KeyObject } from 'node:crypto';

function integer(name: string, fallback: number, min = 1, max = 86400): number {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Invalid ${name}`);
  return value;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export type Config = {
  port: number;
  secret: string;
  smsMode: 'test';
  testSmsCode: string;
  otp: { ttl: number; cooldown: number; maxAttempts: number; phonePerHour: number; sourcePerMinute: number };
  trustProxyHops: number;
  idempotencyTtl: number;
  keycloak: { url: string; realm: string; clientId: string; clientSecret: string; timeoutMs: number };
  ticket: { key: KeyObject; issuer: string; lifetime: number };
};

export function loadConfig(): Config {
  const secret = required('ACCOUNTS_SECRET');
  if (secret.length < 32) throw new Error('ACCOUNTS_SECRET must be at least 32 characters');
  // Only the test SMS adapter exists so far; a real provider is chosen in TZ D04.
  if (process.env.SMS_MODE !== 'test') throw new Error('SMS_MODE=test is the only supported mode');
  if (process.env.NODE_ENV === 'production') throw new Error('The test SMS adapter must not run in production');
  const testSmsCode = required('TEST_SMS_CODE');
  if (!/^\d{6}$/.test(testSmsCode)) throw new Error('TEST_SMS_CODE must be six digits');
  // PEM, or bare base64 PKCS#8 DER so the key fits on one line of an .env file.
  const raw = required('TICKET_PRIVATE_KEY').trim();
  const key = raw.includes('BEGIN')
    ? createPrivateKey(raw.replace(/\\n/g, '\n'))
    : createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('TICKET_PRIVATE_KEY must be an EC P-256 private key');
  }
  return {
    port: integer('PORT', 3100, 1, 65535),
    secret,
    smsMode: 'test',
    testSmsCode,
    otp: {
      ttl: integer('OTP_TTL_SECONDS', 300),
      cooldown: integer('OTP_RESEND_SECONDS', 60),
      maxAttempts: integer('OTP_MAX_ATTEMPTS', 5, 1, 100),
      phonePerHour: integer('OTP_PHONE_HOURLY_LIMIT', 5, 1, 1000),
      sourcePerMinute: integer('OTP_SOURCE_LIMIT', 30, 1, 100000),
    },
    trustProxyHops: integer('TRUST_PROXY_HOPS', 0, 0, 10),
    idempotencyTtl: integer('IDEMPOTENCY_TTL_SECONDS', 86400),
    keycloak: {
      url: required('KEYCLOAK_URL').replace(/\/+$/, ''),
      realm: process.env.KEYCLOAK_REALM || 'customers',
      clientId: process.env.KEYCLOAK_CLIENT_ID || 'accounts',
      clientSecret: required('KEYCLOAK_CLIENT_SECRET'),
      timeoutMs: integer('KEYCLOAK_TIMEOUT_MS', 5000, 100, 60000),
    },
    ticket: { key, issuer: process.env.TICKET_ISSUER || 'accounts', lifetime: integer('TICKET_LIFETIME_SECONDS', 30, 5, 60) },
  };
}
