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

/** Localised jsonb text: the requested language, else Uzbek (always present). */
export function pick(text: Record<string, string> | null | undefined, lang: Lang): string {
  if (!text) return '';
  return text[lang] || text.uz || Object.values(text)[0] || '';
}


export const PLANS: Record<string, Record<Lang, string>> = {
  premium_month: { uz: 'Premium · Oylik', ru: 'Premium · Месяц', en: 'Premium · Monthly' },
  premium_year: { uz: 'Premium · Yillik', ru: 'Premium · Год', en: 'Premium · Yearly' },
};

/** Labels for bonus ledger lines; the key is the rule code, the redemption purpose or the entry kind. */
export const BONUS: Record<string, Record<Lang, string>> = {
  welcome: { uz: 'Xush kelibsiz bonusi', ru: 'Приветственный бонус', en: 'Welcome bonus' },
  referral: { uz: 'Doʻst taklifi', ru: 'Приглашение друга', en: 'Friend referral' },
  recipe_completed: { uz: 'Taom tugallandi', ru: 'Блюдо приготовлено', en: 'Dish completed' },
  premium_discount: { uz: 'Premium chegirmasi', ru: 'Скидка на Premium', en: 'Premium discount' },
  ai_credits: { uz: 'AI kreditlari', ru: 'AI-кредиты', en: 'AI credits' },
  expiry: { uz: 'Muddati tugadi', ru: 'Срок истёк', en: 'Expired' },
  reversal: { uz: 'Bekor qilindi', ru: 'Отменено', en: 'Reversed' },
  adjustment: { uz: 'Tuzatish', ru: 'Корректировка', en: 'Adjustment' },
};

export const label = (table: Record<string, Record<Lang, string>>, code: string, lang: Lang) => table[code]?.[lang] ?? code;

type Msg = { status: number; retryable: boolean; message: Record<Lang, string> };
export const ERRORS = {
  VALIDATION_ERROR: { status: 400, retryable: false, message: {
    uz: 'Soʻrov notoʻgʻri yoki maydonlar xato toʻldirilgan.', ru: 'Некорректный запрос или неверно заполненные поля.', en: 'The request is malformed or has invalid fields.' } },
  AUTH_REQUIRED: { status: 401, retryable: false, message: { uz: 'Avval tizimga kiring.', ru: 'Сначала войдите в аккаунт.', en: 'Sign in first.' } },
  SIGNATURE_INVALID: { status: 401, retryable: false, message: {
    uz: 'Imzo notoʻgʻri yoki eskirgan.', ru: 'Подпись неверна или устарела.', en: 'The signature is invalid or stale.' } },
  FORBIDDEN: { status: 403, retryable: false, message: { uz: 'Bu amal uchun ruxsatingiz yoʻq.', ru: 'Недостаточно прав для этого действия.', en: 'You are not allowed to do this.' } },
  NOT_FOUND: { status: 404, retryable: false, message: { uz: 'Bunday manba topilmadi.', ru: 'Ресурс не найден.', en: 'No such resource.' } },
  METHOD_NOT_ALLOWED: { status: 405, retryable: false, message: { uz: 'Bu usulga ruxsat berilmagan.', ru: 'Метод не поддерживается.', en: 'Method not allowed.' } },
  ALREADY_SUBSCRIBED: { status: 409, retryable: false, message: {
    uz: 'Sizda Premium allaqachon faol.', ru: 'У вас уже активен Premium.', en: 'Premium is already active.' } },
  INSUFFICIENT_BALANCE: { status: 409, retryable: false, message: {
    uz: 'Bonus balans yetarli emas.', ru: 'Недостаточно бонусов на балансе.', en: 'Not enough bonus points.' } },
  REFERRAL_INVALID: { status: 409, retryable: false, message: {
    uz: 'Taklif kodi notoʻgʻri.', ru: 'Неверный код приглашения.', en: 'This referral code is not valid.' } },
  REFERRAL_ALREADY_SET: { status: 409, retryable: false, message: {
    uz: 'Taklif kodi allaqachon kiritilgan.', ru: 'Код приглашения уже указан.', en: 'A referral code was already applied.' } },
  ALREADY_REVERSED: { status: 409, retryable: false, message: {
    uz: 'Bu yozuv allaqachon bekor qilingan.', ru: 'Эта запись уже отменена.', en: 'This entry was already reversed.' } },
  IDEMPOTENCY_CONFLICT: { status: 422, retryable: false, message: {
    uz: 'Bu Idempotency-Key boshqa soʻrov bilan ishlatilgan.', ru: 'Этот Idempotency-Key уже использован с другим запросом.', en: 'This Idempotency-Key was used with a different request.' } },
  SERVICE_UNAVAILABLE: { status: 503, retryable: true, message: {
    uz: 'Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.', ru: 'Сервис временно недоступен. Повторите позже.', en: 'A dependency is unavailable. Retry later.' } },
  INTERNAL_ERROR: { status: 500, retryable: false, message: { uz: 'Kutilmagan xatolik.', ru: 'Непредвиденная ошибка.', en: 'Unexpected error.' } },
} satisfies Record<string, Msg>;
export type ErrorCode = keyof typeof ERRORS;
