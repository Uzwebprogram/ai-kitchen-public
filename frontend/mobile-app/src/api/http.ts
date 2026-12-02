import { randomUUID } from 'expo-crypto';
import { ApiError, currentLanguage } from './accounts';
import { API_URL } from './config';

// Token provider set by AuthProvider: returns a fresh access token or null when signed out.
let tokenProvider: () => Promise<string | null> = async () => null;
export function setTokenProvider(fn: () => Promise<string | null>) {
  tokenProvider = fn;
}

// Called when the server says the account is blocked (ACCOUNT_BLOCKED): AuthProvider shows the message and signs out.
let blockedHandler: (message: string) => void = () => undefined;
export function setBlockedHandler(fn: (message: string) => void) {
  blockedHandler = fn;
}

type Opts = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  body?: unknown;
  auth?: 'required' | 'optional';
  idempotent?: boolean;
  idempotencyKey?: string;
};

/** Gateway call with Accept-Language, optional Bearer, error envelope → ApiError. */
export async function api<T>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': currentLanguage(),
  };
  if (opts.auth) {
    const token = await tokenProvider();
    if (token) headers.Authorization = `Bearer ${token}`;
    else if (opts.auth === 'required') throw new ApiError('AUTH_INVALID_REFRESH_TOKEN', 'Not signed in');
  }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  // A caller-held key lets a retry of the same operation replay instead of repeating it.
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  else if (opts.idempotent) headers['Idempotency-Key'] = randomUUID();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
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
    if (err?.code === 'ACCOUNT_BLOCKED') blockedHandler(err.message);
    if (err?.code) throw new ApiError(err.code, err.message, err.details ?? {}, !!err.retryable, err.request_id);
    throw new ApiError('INTERNAL_ERROR', `HTTP ${res.status}`, {}, res.status >= 500);
  }
  return json as T;
}
