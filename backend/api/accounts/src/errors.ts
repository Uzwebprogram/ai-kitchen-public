/**
 * Error envelope from the architecture template (section 7.5):
 * {"error": {"code", "message", "details", "request_id", "retryable"}}.
 * `retryable` tells the client whether repeating the same request can succeed.
 * `message` is in the caller's language (Accept-Language: uz, ru, en; default uz), set when the response is sent.
 */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'ACCOUNT_BLOCKED'
  | 'VERSION_CONFLICT'
  | 'AUTH_INVALID_OTP'
  | 'AUTH_OTP_EXPIRED'
  | 'AUTH_TOO_MANY_ATTEMPTS'
  | 'AUTH_INVALID_REFRESH_TOKEN'
  | 'RATE_LIMITED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export const LANGS = ['uz', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];

type Text = Record<Lang, string>;
const CATALOG: Record<ErrorCode, { status: number; retryable: boolean; message: Text }> = {
  VALIDATION_ERROR: { status: 400, retryable: false, message: { uz: 'Soʻrov notoʻgʻri yoki maydonlar xato toʻldirilgan.', ru: 'Некорректный запрос или неверно заполненные поля.', en: 'The request is malformed or has invalid fields.' } },
  NOT_FOUND: { status: 404, retryable: false, message: { uz: 'Bunday manba topilmadi.', ru: 'Ресурс не найден.', en: 'No such resource.' } },
  METHOD_NOT_ALLOWED: { status: 405, retryable: false, message: { uz: 'Bu usul qoʻllab-quvvatlanmaydi.', ru: 'Метод не поддерживается.', en: 'Method not allowed.' } },
  AUTH_REQUIRED: { status: 401, retryable: false, message: { uz: 'Avval tizimga kiring.', ru: 'Сначала войдите в аккаунт.', en: 'Sign in first.' } },
  FORBIDDEN: { status: 403, retryable: false, message: { uz: 'Bu amal uchun ruxsat yoʻq.', ru: 'Нет прав на это действие.', en: 'You do not have permission for this.' } },
  ACCOUNT_BLOCKED: { status: 403, retryable: false, message: { uz: 'Hisob bloklangan. Qoʻllab-quvvatlash xizmatiga murojaat qiling.', ru: 'Аккаунт заблокирован. Обратитесь в поддержку.', en: 'This account is blocked. Contact support.' } },
  VERSION_CONFLICT: { status: 409, retryable: false, message: { uz: 'Profil boshqa qurilmada oʻzgargan. Yangi holat koʻrsatildi.', ru: 'Профиль изменён на другом устройстве. Показано актуальное.', en: 'The profile changed elsewhere. Showing the current one.' } },
  AUTH_INVALID_OTP: { status: 401, retryable: false, message: { uz: 'Kod notoʻgʻri, ishlatilgan yoki yangisi bilan almashtirilgan.', ru: 'Код неверный, использован или заменён новым.', en: 'The code is wrong, used or replaced by a newer one.' } },
  AUTH_OTP_EXPIRED: { status: 401, retryable: false, message: { uz: 'Kod muddati tugagan. Yangisini soʻrang.', ru: 'Срок действия кода истёк. Запросите новый.', en: 'The code has expired. Request a new one.' } },
  AUTH_TOO_MANY_ATTEMPTS: { status: 429, retryable: false, message: { uz: 'Notoʻgʻri kod koʻp kiritildi. Yangisini soʻrang.', ru: 'Слишком много неверных кодов. Запросите новый.', en: 'Too many wrong codes. Request a new one.' } },
  AUTH_INVALID_REFRESH_TOKEN: { status: 401, retryable: false, message: { uz: 'Sessiya tugagan. Qaytadan kiring.', ru: 'Сессия истекла. Войдите снова.', en: 'The refresh token is invalid, expired or already used.' } },
  RATE_LIMITED: { status: 429, retryable: true, message: { uz: 'Soʻrovlar juda koʻp. Koʻrsatilgan vaqtdan keyin urinib koʻring.', ru: 'Слишком много запросов. Повторите после указанной паузы.', en: 'Too many requests. Retry after the given delay.' } },
  IDEMPOTENCY_CONFLICT: { status: 422, retryable: false, message: { uz: 'Bu Idempotency-Key boshqa soʻrov bilan ishlatilgan.', ru: 'Этот Idempotency-Key уже использован с другим запросом.', en: 'This Idempotency-Key was used with a different request.' } },
  SERVICE_UNAVAILABLE: { status: 503, retryable: true, message: { uz: 'Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.', ru: 'Сервис временно недоступен. Повторите позже.', en: 'A dependency is unavailable. Retry later.' } },
  INTERNAL_ERROR: { status: 500, retryable: false, message: { uz: 'Kutilmagan xatolik.', ru: 'Непредвиденная ошибка.', en: 'Unexpected error.' } },
};

export type Outcome = {
  status: number;
  body: Record<string, unknown> | null;
  retryAfter?: number;
  retryable?: boolean;
};

export function failure(code: ErrorCode, details: Record<string, unknown> = {}, retryAfter?: number): Outcome {
  const entry = CATALOG[code];
  if (retryAfter !== undefined) details = { ...details, retry_after_seconds: retryAfter };
  return {
    status: entry.status,
    retryable: entry.retryable,
    retryAfter,
    body: { error: { code, message: entry.message.en, details, retryable: entry.retryable } },
  };
}

export function message(code: string, lang: Lang): string | undefined {
  return (CATALOG as Record<string, { message: Text }>)[code]?.message[lang];
}

/** Best supported language from Accept-Language (q-values honoured), default uz. */
export function negotiate(header: string | string[] | undefined): Lang {
  const raw = Array.isArray(header) ? header.join(',') : header ?? '';
  const ranked = raw.split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().toLowerCase().split(';');
      const q = Number(params.map(p => p.trim()).find(p => p.startsWith('q='))?.slice(2) ?? 1);
      return { base: tag.split('-')[0], q: Number.isFinite(q) ? q : 0, i };
    })
    .filter(x => x.base && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { base } of ranked) if ((LANGS as readonly string[]).includes(base)) return base as Lang;
  return 'uz';
}

/** Thrown when Keycloak or PostgreSQL cannot answer; becomes 503 SERVICE_UNAVAILABLE. */
export class Unavailable extends Error {}
