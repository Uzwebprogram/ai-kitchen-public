import { randomUUID } from 'expo-crypto';
import { API_URL } from './config';

// Shapes from contracts/openapi/accounts.json
export type OtpChallenge = {
  challenge_id: string;
  expires_in_seconds: number;
  resend_after_seconds: number;
};
export type Tokens = {
  token_type: 'Bearer';
  access_token: string;
  expires_in_seconds: number;
  refresh_token: string;
  refresh_expires_in_seconds: number;
};
export type Session = Tokens & { account_id: string; is_new_account: boolean };

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'AUTH_INVALID_OTP'
  | 'AUTH_OTP_EXPIRED'
  | 'AUTH_TOO_MANY_ATTEMPTS'
  | 'AUTH_INVALID_REFRESH_TOKEN'
  | 'RATE_LIMITED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR'
  | (string & {});

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: {
      retry_after_seconds?: number;
      attempts_remaining?: number;
      [k: string]: unknown;
    } = {},
    readonly retryable = false,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;

let language = 'uz';
/** Sent as Accept-Language so Accounts returns error.message in the person's language. */
export function setApiLanguage(lang: string) {
  language = lang;
}
export const currentLanguage = () => language;

async function post<T>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Accept-Language': language,
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new ApiError('NETWORK_ERROR', e instanceof Error ? e.message : 'Network error', {}, true);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error;
    if (err?.code) throw new ApiError(err.code, err.message, err.details ?? {}, !!err.retryable, err.request_id);
    throw new ApiError('INTERNAL_ERROR', `HTTP ${res.status}`, {}, res.status >= 500);
  }
  return json as T;
}

/**
 * Runs a POST with one Idempotency-Key and retries it on network loss, so a dropped
 * response never issues a second SMS or consumes the code twice.
 */
async function idempotent<T>(path: string, body: unknown): Promise<T> {
  const key = randomUUID();
  try {
    return await post<T>(path, body, key);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'NETWORK_ERROR') return post<T>(path, body, key);
    throw e;
  }
}

export const accounts = {
  requestOtp: (phone: string) => idempotent<OtpChallenge>('/v1/auth/otp', { phone, purpose: 'login' }),
  verifyOtp: (challenge_id: string, code: string, device_id: string) =>
    idempotent<Session>('/v1/auth/otp/verify', {
      challenge_id,
      code,
      device_id,
    }),
  refresh: (refresh_token: string) => post<Tokens>('/v1/auth/refresh', { refresh_token }),
  logout: (refresh_token: string) => post<void>('/v1/auth/logout', { refresh_token }),
};

/** Normalises 9-digit national input, spaces/dashes and 998… to E.164 (+998XXXXXXXXX). */
export function normalizePhone(input: string): string | null {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('998') && d.length === 12) d = d.slice(3);
  return /^[0-9]{9}$/.test(d) ? `+998${d}` : null;
}

/**
 * Text for an error: Accounts already localises error.message by Accept-Language;
 * connection problems have no server message, so the app supplies its own.
 */
export function errorText(e: unknown, t: (k: 'err.network' | 'err.unknown') => string): string {
  if (e instanceof ApiError) {
    if (e.code === 'NETWORK_ERROR') return t('err.network');
    if (e.message && !e.message.startsWith('HTTP ')) return e.message;
  }
  return t('err.unknown');
}
