import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
/** A port the OS says is free right now (a fixed random range can hit an ephemeral port already in use). */
const freePort = () => new Promise<string>(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(String(p))); }); });

const SECRET = randomUUID() + randomUUID();
export const INTERNAL_TOKEN = 'accounts-test-internal-token-0123456789';
export const KEYCLOAK_URL = process.env.KEYCLOAK_URL ?? 'http://localhost:8080';

/** Starts the service on its own port. Needs PG* (service role), KEYCLOAK_CLIENT_SECRET and TICKET_PRIVATE_KEY. */
export async function startService(env: Record<string, string> = {}): Promise<{ url: string; stop: () => void }> {
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, ['src/server.ts'], {
    env: {
      ...process.env, PORT: port, SMS_MODE: 'test', TEST_SMS_CODE: '012345', ACCOUNTS_SECRET: SECRET,
      OTP_RESEND_SECONDS: '2', OTP_MAX_ATTEMPTS: '3', OTP_SOURCE_LIMIT: '1000', OTP_PHONE_HOURLY_LIMIT: '100',
      KEYCLOAK_URL, INTERNAL_TOKEN, ...env,
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/healthz')).ok) break; } catch { await wait(100); }
  }
  return { url, stop: () => child.kill() };
}

export type Reply = { status: number; headers: Headers; body: any };

export function client(base: string) {
  return async function post(path: string, body: unknown, key: string | null = randomUUID(), extra: Record<string, string> = {}): Promise<Reply> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extra };
    if (key) headers['Idempotency-Key'] = key;
    const r = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
  };
}

export const phone = () => '+99890' + String(randomInt(10_000_000)).padStart(7, '0');
export const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
export { wait };
