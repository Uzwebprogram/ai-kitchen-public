export const LANGS = ['uz', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export function negotiate(header: string | string[] | undefined): Lang {
  const raw = Array.isArray(header) ? header.join(',') : header ?? '';
  const ranked = raw.split(',').map((part, i) => {
    const [tag, ...params] = part.trim().toLowerCase().split(';');
    const q = Number(params.map(p => p.trim()).find(p => p.startsWith('q='))?.slice(2) ?? 1);
    return { base: tag.split('-')[0], q: Number.isFinite(q) ? q : 0, i };
  }).filter(x => x.base && x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { base } of ranked) if ((LANGS as readonly string[]).includes(base)) return base as Lang;
  return 'uz';
}

export type ErrorCode = 'NOT_FOUND' | 'AUTH_REQUIRED' | 'AUTH_INVALID_TOKEN' | 'FORBIDDEN' | 'RATE_LIMITED' | 'SERVICE_UNAVAILABLE';

export const ERRORS: Record<ErrorCode, { status: number; retryable: boolean; message: Record<Lang, string> }> = {
  NOT_FOUND: { status: 404, retryable: false, message: { uz: 'Bunday manba topilmadi.', ru: 'Ресурс не найден.', en: 'No such resource.' } },
  AUTH_REQUIRED: { status: 401, retryable: false, message: { uz: 'Avval tizimga kiring.', ru: 'Сначала войдите в аккаунт.', en: 'Sign in first.' } },
  AUTH_INVALID_TOKEN: { status: 401, retryable: false, message: {
    uz: 'Sessiya muddati tugagan yoki yaroqsiz. Qaytadan kiring.', ru: 'Сессия истекла или недействительна. Войдите снова.', en: 'The session is expired or invalid. Sign in again.' } },
  FORBIDDEN: { status: 403, retryable: false, message: { uz: 'Bu amal uchun ruxsatingiz yoʻq.', ru: 'Недостаточно прав для этого действия.', en: 'You are not allowed to do this.' } },
  RATE_LIMITED: { status: 429, retryable: true, message: {
    uz: 'Soʻrovlar juda koʻp. Birozdan soʻng urinib koʻring.', ru: 'Слишком много запросов. Повторите чуть позже.', en: 'Too many requests. Retry after the given delay.' } },
  SERVICE_UNAVAILABLE: { status: 503, retryable: true, message: {
    uz: 'Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.', ru: 'Сервис временно недоступен. Повторите позже.', en: 'A dependency is unavailable. Retry later.' } },
};
