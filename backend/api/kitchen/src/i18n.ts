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

export const LEVELS: Record<string, Record<Lang, string>> = {
  easy: { uz: 'Oson', ru: 'Легко', en: 'Easy' },
  medium: { uz: 'Oʻrta', ru: 'Средне', en: 'Medium' },
  hard: { uz: 'Murakkab', ru: 'Сложно', en: 'Hard' },
};

export const ALLERGENS: Record<string, Record<Lang, string>> = {
  gluten: { uz: 'Gluten', ru: 'Глютен', en: 'Gluten' },
  egg: { uz: 'Tuxum', ru: 'Яйца', en: 'Eggs' },
  nuts: { uz: 'Yongʻoq', ru: 'Орехи', en: 'Nuts' },
  milk: { uz: 'Sut', ru: 'Молоко', en: 'Milk' },
  fish: { uz: 'Baliq', ru: 'Рыба', en: 'Fish' },
  soy: { uz: 'Soya', ru: 'Соя', en: 'Soy' },
  sesame: { uz: 'Kunjut', ru: 'Кунжут', en: 'Sesame' },
};

export const UNITS: Record<string, Record<Lang, string>> = {
  g: { uz: 'g', ru: 'г', en: 'g' },
  kg: { uz: 'kg', ru: 'кг', en: 'kg' },
  ml: { uz: 'ml', ru: 'мл', en: 'ml' },
  l: { uz: 'l', ru: 'л', en: 'l' },
  pcs: { uz: 'dona', ru: 'шт.', en: 'pcs' },
  tbsp: { uz: 'osh qoshiq', ru: 'ст. л.', en: 'tbsp' },
  tsp: { uz: 'choy qoshiq', ru: 'ч. л.', en: 'tsp' },
  head: { uz: 'bosh', ru: 'головка', en: 'head' },
  clove: { uz: 'tishcha', ru: 'зубчик', en: 'clove' },
  bunch: { uz: 'bogʻ', ru: 'пучок', en: 'bunch' },
  to_taste: { uz: 'taʼbga koʻra', ru: 'по вкусу', en: 'to taste' },
};

export const label = (table: Record<string, Record<Lang, string>>, code: string, lang: Lang) => table[code]?.[lang] ?? code;

export type ErrorCode =
  | 'VALIDATION_ERROR' | 'NOT_FOUND' | 'METHOD_NOT_ALLOWED' | 'AUTH_REQUIRED' | 'FORBIDDEN'
  | 'VERSION_CONFLICT' | 'SESSION_CLOSED' | 'QUOTA_EXCEEDED' | 'SERVICE_UNAVAILABLE' | 'INTERNAL_ERROR';

export const ERRORS: Record<ErrorCode, { status: number; retryable: boolean; message: Record<Lang, string> }> = {
  VALIDATION_ERROR: { status: 400, retryable: false, message: {
    uz: 'Soʻrov notoʻgʻri yoki maydonlar xato toʻldirilgan.', ru: 'Некорректный запрос или неверно заполненные поля.', en: 'The request is malformed or has invalid fields.' } },
  NOT_FOUND: { status: 404, retryable: false, message: { uz: 'Bunday manba topilmadi.', ru: 'Ресурс не найден.', en: 'No such resource.' } },
  METHOD_NOT_ALLOWED: { status: 405, retryable: false, message: { uz: 'Bu usulga ruxsat berilmagan.', ru: 'Метод не поддерживается.', en: 'Method not allowed.' } },
  AUTH_REQUIRED: { status: 401, retryable: false, message: { uz: 'Avval tizimga kiring.', ru: 'Сначала войдите в аккаунт.', en: 'Sign in first.' } },
  FORBIDDEN: { status: 403, retryable: false, message: { uz: 'Bu amal uchun ruxsatingiz yoʻq.', ru: 'Недостаточно прав для этого действия.', en: 'You are not allowed to do this.' } },
  VERSION_CONFLICT: { status: 409, retryable: false, message: {
    uz: 'Holat boshqa qurilmada oʻzgargan. Yangi holat koʻrsatildi.', ru: 'Состояние изменилось на другом устройстве. Показано актуальное.', en: 'The state changed elsewhere. Showing the current one.' } },
  SESSION_CLOSED: { status: 409, retryable: false, message: {
    uz: 'Bu sessiya tugagan yoki pauzada.', ru: 'Эта сессия завершена или на паузе.', en: 'This session is finished or paused.' } },
  QUOTA_EXCEEDED: { status: 429, retryable: false, message: {
    uz: 'Bu oy uchun limit tugadi. Mahsulotlarni qoʻlda tanlashingiz mumkin.', ru: 'Лимит на этот месяц исчерпан. Продукты можно выбрать вручную.', en: 'The monthly limit is used up. You can pick products by hand.' } },
  SERVICE_UNAVAILABLE: { status: 503, retryable: true, message: {
    uz: 'Xizmat vaqtincha ishlamayapti. Birozdan soʻng urinib koʻring.', ru: 'Сервис временно недоступен. Повторите позже.', en: 'A dependency is unavailable. Retry later.' } },
  INTERNAL_ERROR: { status: 500, retryable: false, message: { uz: 'Kutilmagan xatolik.', ru: 'Непредвиденная ошибка.', en: 'Unexpected error.' } },
};
