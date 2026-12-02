import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth/AuthContext';
import { config } from './config';
import { useT } from './i18n';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

type Opts = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; idempotent?: boolean };

/** Gateway calls with the staff token and the UI language; errors carry the server's localised message. */
export function useApi() {
  const { getToken } = useAuth();
  const { lang } = useT();
  return useCallback(
    async <T>(path: string, o: Opts = {}): Promise<T> => {
      const token = await getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': lang };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (o.body !== undefined) headers['Content-Type'] = 'application/json';
      if (o.idempotent) headers['Idempotency-Key'] = crypto.randomUUID();
      let res: Response;
      try {
        res = await fetch(config.apiUrl + path, { method: o.method ?? 'GET', headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
      } catch {
        throw new ApiError('NETWORK_ERROR', lang === 'ru' ? 'Нет связи с сервером' : lang === 'en' ? 'Cannot reach the server' : 'Server bilan aloqa yoʻq', 0);
      }
      if (res.status === 204) return undefined as T;
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(json?.error?.code ?? 'INTERNAL_ERROR', json?.error?.message ?? `HTTP ${res.status}`, res.status);
      return json as T;
    },
    [getToken, lang],
  );
}

/** Loads on mount and when deps change; stale responses are dropped. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    setLoading(true);
    setError(undefined);
    fn()
      .then((d) => n === seq.current && setData(d))
      .catch((e: Error) => n === seq.current && setError(e))
      .finally(() => n === seq.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { data, error, loading, reload, setData };
}

/** Three-language inline text for pages whose strings are not in the shared dictionary yet. */
export function useL() {
  const { lang } = useT();
  return (uz: string, ru: string, en: string) => (lang === 'ru' ? ru : lang === 'en' ? en : uz);
}

export const fmt = (n: number) => n.toLocaleString('ru-RU').replace(/ /g, ' ');

/** Fixed DD.MM.YYYY HH:mm: browsers render the uz-UZ locale inconsistently ("2026 M11 24"). */
export function dt(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const hasRole = (roles: readonly string[], allowed: readonly string[]) => roles.some((r) => allowed.includes(r));
