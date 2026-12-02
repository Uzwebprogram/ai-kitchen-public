import type { Lang } from '../i18n';

const WEEKDAYS: Record<Lang, string[]> = {
  uz: ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'],
  ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};
const MONTHS: Record<Lang, string[]> = {
  uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

/** A diary date (YYYY-MM-DD, a Tashkent day) as a calendar date; read with getUTC* only. */
const asDate = (day: string) => new Date(day + 'T00:00:00Z');

/** Today in Tashkent (UTC+5), the same day boundary the server uses. */
export const tashkentToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
export const shiftDay = (day: string, n: number) => new Date(asDate(day).getTime() + n * 86400_000).toISOString().slice(0, 10);

export const weekday = (day: string, lang: Lang) => WEEKDAYS[lang][asDate(day).getUTCDay()];
export const dayOfMonth = (day: string) => asDate(day).getUTCDate();

/** "26-noyabr", "26 ноября", "November 26". */
export const longDate = (day: string, lang: Lang) => {
  const d = asDate(day);
  const m = MONTHS[lang][d.getUTCMonth()];
  return lang === 'uz' ? `${d.getUTCDate()}-${m}` : lang === 'ru' ? `${d.getUTCDate()} ${m}` : `${m} ${d.getUTCDate()}`;
};

export const fmtG = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n * 10) / 10).replace('.', ','));
