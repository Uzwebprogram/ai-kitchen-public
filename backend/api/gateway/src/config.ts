function integer(name: string, fallback: number, min: number, max: number): number {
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
const url = (name: string) => required(name).replace(/\/+$/, '');

export function loadConfig() {
  const internalToken = required('INTERNAL_TOKEN');
  if (internalToken.length < 32) throw new Error('INTERNAL_TOKEN must be at least 32 characters');
  const keycloakUrl = url('KEYCLOAK_URL');
  return {
    port: integer('PORT', 8000, 1, 65535),
    internalToken,
    upstreams: { accounts: url('ACCOUNTS_URL'), kitchen: url('KITCHEN_URL'), commerce: url('COMMERCE_URL'),
      /** Optional so older local runners keep working; its routes answer 503 until it is set. */
      operations: (process.env.OPERATIONS_URL ?? '').replace(/\/+$/, ''),
      ai: (process.env.AI_URL ?? '').replace(/\/+$/, ''),
      live: (process.env.LIVE_URL ?? '').replace(/\/+$/, '') },
    keycloak: {
      /** Where the gateway fetches JWKS (inside the cluster). */
      url: keycloakUrl,
      /** What tokens carry in "iss" (the public Keycloak URL). */
      issuerBase: (process.env.KEYCLOAK_ISSUER_BASE || keycloakUrl).replace(/\/+$/, ''),
      customerRealm: process.env.KEYCLOAK_CUSTOMER_REALM || 'customers',
      staffRealm: process.env.KEYCLOAK_STAFF_REALM || 'staff',
      customerAudience: process.env.CUSTOMER_AUDIENCE || 'ai-kitchen-api',
      staffAudience: process.env.STAFF_AUDIENCE || 'ai-kitchen-admin-api',
    },
    redisUrl: process.env.REDIS_URL || '',
    rateLimit: {
      perIpPerMinute: integer('RATE_LIMIT_IP_PER_MINUTE', 300, 1, 1_000_000),
      perSubjectPerMinute: integer('RATE_LIMIT_SUBJECT_PER_MINUTE', 120, 1, 1_000_000),
    },
    trustProxyHops: integer('TRUST_PROXY_HOPS', 0, 0, 10),
    corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
    upstreamTimeoutMs: integer('UPSTREAM_TIMEOUT_MS', 10000, 100, 120000),
  };
}
export type Config = ReturnType<typeof loadConfig>;
