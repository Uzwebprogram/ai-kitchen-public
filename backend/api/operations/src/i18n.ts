/** Languages of the product (TZ): Uzbek (Latin), Russian, English. */
export const LANGS = ['uz', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'uz';

/** Picks the best supported language from an Accept-Language header (RFC 9110 q-values). */
export function negotiate(header: string | string[] | undefined): Lang {
  const raw = Array.isArray(header) ? header.join(',') : header ?? '';
  const ranked = raw
    .split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().toLowerCase().split(';');
      const q = Number(params.map(p => p.trim()).find(p => p.startsWith('q='))?.slice(2) ?? 1);
      return { base: tag.split('-')[0], q: Number.isFinite(q) ? q : 0, i };
    })
    .filter(x => x.base && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { base } of ranked) if ((LANGS as readonly string[]).includes(base)) return base as Lang;
  return DEFAULT_LANG;
}


/** Resolves every {uz, ru, en} object in a CMS document to one string, recursively. */
export function localize(node: unknown, lang: Lang): unknown {
  if (Array.isArray(node)) return node.map(n => localize(n, lang));
  if (node && typeof node === 'object') {
    if (isLocalized(node)) { const t = node as Record<string, string>; return t[lang] || t.uz; }
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, localize(v, lang)]));
  }
  return node;
}
export function isLocalized(node: unknown): boolean {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  const keys = Object.keys(node);
  return keys.length > 0 && keys.every(k => (LANGS as readonly string[]).includes(k));
}

type Msg = { status: number; retryable: boolean; message: Record<Lang, string> };
export const ERRORS = {
  VALIDATION_ERROR: { status: 400, retryable: false, message: {
    uz: 'Soʻrov notoʻgʻri yoki maydonlar xato toʻldirilgan.', ru: 'Некорректный запрос или неверно заполненные поля.', en: 'The request is malformed or has invalid fields.' } },
  CONSENT_REQUIRED: { status: 400, retryable: false, message: {
    uz: 'Davom etish uchun roziligingiz kerak.', ru: 'Чтобы продолжить, нужно ваше согласие.', en: 'Your consent is needed to continue.' } },
  TRANSLATION_MISSING: { status: 400, retryable: false, message: {
    uz: 'Barcha matnlar uch tilda boʻlishi kerak.', ru: 'Все тексты должны быть на трёх языках.', en: 'Every text needs all three languages.' } },
  AUTH_REQUIRED: { status: 401, retryable: false, message: { uz: 'Avval tizimga kiring.', ru: 'Сначала войдите в аккаунт.', en: 'Sign in first.' } },
  FORBIDDEN: { status: 403, retryable: false, message: { uz: 'Bu amal uchun ruxsatingiz yoʻq.', ru: 'Недостаточно прав для этого действия.', en: 'You are not allowed to do this.' } },
  NOT_FOUND: { status: 404, retryable: false, message: { uz: 'Bunday manba topilmadi.', ru: 'Ресурс не найден.', en: 'No such resource.' } },
  METHOD_NOT_ALLOWED: { status: 405, retryable: false, message: { uz: 'Bu usulga ruxsat berilmagan.', ru: 'Метод не поддерживается.', en: 'Method not allowed.' } },
  VERSION_CONFLICT: { status: 409, retryable: false, message: {
    uz: 'Maʼlumot boshqa xodim tomonidan oʻzgartirildi. Sahifani yangilang.', ru: 'Данные уже изменил другой сотрудник. Обновите страницу.', en: 'Someone else changed this. Reload and try again.' } },
  TICKET_CLOSED: { status: 409, retryable: false, message: {
    uz: 'Murojaat yopilgan. Yangi murojaat oching.', ru: 'Обращение закрыто. Откройте новое.', en: 'This ticket is closed. Open a new one.' } },
  NO_DRAFT: { status: 409, retryable: false, message: {
    uz: 'Nashr qilish uchun qoralama yoʻq.', ru: 'Нет черновика для публикации.', en: 'There is no draft to publish.' } },
  IDEMPOTENCY_CONFLICT: { status: 422, retryable: false, message: {
    uz: 'Bu Idempotency-Key boshqa soʻrov bilan ishlatilgan.', ru: 'Этот Idempotency-Key уже использован с другим запросом.', en: 'This Idempotency-Key was used with a different request.' } },
  SERVICE_UNAVAILABLE: { status: 503, retryable: true, message: {
    uz: 'Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.', ru: 'Сервис временно недоступен. Повторите позже.', en: 'A dependency is unavailable. Retry later.' } },
  INTERNAL_ERROR: { status: 500, retryable: false, message: { uz: 'Kutilmagan xatolik.', ru: 'Непредвиденная ошибка.', en: 'Unexpected error.' } },
} satisfies Record<string, Msg>;
export type ErrorCode = keyof typeof ERRORS;
