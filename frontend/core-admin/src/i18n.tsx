import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const LANGS = ['uz', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];
const KEY = 'aik.admin.lang';

const uz = {
  'login.hero': 'Retseptlar, AI va toʻlovlar bitta boshqaruv panelida',
  'login.heroText': 'Har bir oʻzgarish ruxsat bilan tekshiriladi va audit jurnaliga yoziladi. Nashr qilingan versiyani har doim qaytarish mumkin.',
  'login.pill.rbac': 'Rolga asoslangan kirish',
  'login.pill.mfa': 'Majburiy 2FA',
  'login.pill.audit': 'Audit jurnali',
  'login.staffOnly': 'Faqat xodimlar uchun · Kirishlar qayd etiladi',
  'login.title': 'Xush kelibsiz',
  'login.sub': 'Xodim akkauntingiz bilan kiring. Parol va autentifikator ilovasidagi 6 xonali kod soʻraladi.',
  'login.button': 'Kirish',
  'login.loading': 'Yuklanmoqda…',
  'login.note':
    'Kirish Keycloak (realm “staff”) orqali: parol + TOTP majburiy. Birinchi kirishda autentifikator ilovasini ulash soʻraladi. Notoʻgʻri urinishlar bloklanadi va qayd etiladi.',
  'login.error': 'Keycloak bilan bogʻlanib boʻlmadi',
  'lang.label': 'Til',
  'shell.search': 'Foydalanuvchi, retsept, toʻlov ID…',
  'shell.demo': 'Demo maʼlumotlar',
  'shell.demoHint': 'Bu sahifa hali API ga ulanmagan: prototip maʼlumotlari koʻrsatilmoqda. Sahifa matni hozircha oʻzbekcha.',
  'shell.env': 'Muhit',
  'shell.alerts': 'Ogohlantirishlar',
  'shell.collapse': 'Menyuni yigʻish',
  'shell.expand': 'Menyuni ochish',
  'shell.menu': 'Asosiy menyu',
  'shell.roles': 'Rollar',
  'shell.noRole': 'rol berilmagan',
  'shell.logout': 'Chiqish',
  'shell.pilot': 'Pilot: Toshkent',
  'shell.pilotText': 'MVP · 3 til · iOS va Android.',
  'denied.title': 'Bu boʻlim uchun ruxsatingiz yoʻq',
  'denied.need': 'Kerakli ruxsat: {perm}.',
  'denied.or': ' yoki ',
  'denied.roles': 'Sizning rollaringiz: {roles}. Rolni administrator Keycloak’da beradi.',
  'denied.none': 'yoʻq',
  'denied.back': 'Boshqaruv paneliga',
};
type Key = keyof typeof uz;

const ru: Record<Key, string> = {
  'login.hero': 'Рецепты, AI и платежи в одной панели управления',
  'login.heroText': 'Каждое изменение проверяется по правам и пишется в журнал аудита. Опубликованную версию всегда можно откатить.',
  'login.pill.rbac': 'Доступ по ролям',
  'login.pill.mfa': 'Обязательная 2FA',
  'login.pill.audit': 'Журнал аудита',
  'login.staffOnly': 'Только для сотрудников · Входы фиксируются',
  'login.title': 'Добро пожаловать',
  'login.sub': 'Войдите с учётной записью сотрудника. Потребуются пароль и 6-значный код из приложения-аутентификатора.',
  'login.button': 'Войти',
  'login.loading': 'Загрузка…',
  'login.note':
    'Вход через Keycloak (realm «staff»): пароль + TOTP обязательно. При первом входе нужно подключить приложение-аутентификатор. Неверные попытки блокируются и фиксируются.',
  'login.error': 'Не удалось связаться с Keycloak',
  'lang.label': 'Язык',
  'shell.search': 'Пользователь, рецепт, ID платежа…',
  'shell.demo': 'Демо-данные',
  'shell.demoHint': 'Страница ещё не подключена к API: показаны данные прототипа. Текст страницы пока на узбекском.',
  'shell.env': 'Окружение',
  'shell.alerts': 'Оповещения',
  'shell.collapse': 'Свернуть меню',
  'shell.expand': 'Развернуть меню',
  'shell.menu': 'Главное меню',
  'shell.roles': 'Роли',
  'shell.noRole': 'роль не назначена',
  'shell.logout': 'Выйти',
  'shell.pilot': 'Пилот: Ташкент',
  'shell.pilotText': 'MVP · 3 языка · iOS и Android.',
  'denied.title': 'Нет доступа к этому разделу',
  'denied.need': 'Нужное право: {perm}.',
  'denied.or': ' или ',
  'denied.roles': 'Ваши роли: {roles}. Роль назначает администратор в Keycloak.',
  'denied.none': 'нет',
  'denied.back': 'На панель управления',
};

const en: Record<Key, string> = {
  'login.hero': 'Recipes, AI and payments in one control panel',
  'login.heroText': 'Every change is checked against permissions and written to the audit log. A published version can always be rolled back.',
  'login.pill.rbac': 'Role-based access',
  'login.pill.mfa': 'Mandatory 2FA',
  'login.pill.audit': 'Audit log',
  'login.staffOnly': 'Staff only · Sign-ins are logged',
  'login.title': 'Welcome',
  'login.sub': 'Sign in with your staff account. You will need your password and the 6-digit code from your authenticator app.',
  'login.button': 'Sign in',
  'login.loading': 'Loading…',
  'login.note':
    'Sign-in goes through Keycloak (realm “staff”): password + TOTP required. On first sign-in you connect an authenticator app. Failed attempts are locked out and logged.',
  'login.error': 'Cannot reach Keycloak',
  'lang.label': 'Language',
  'shell.search': 'User, recipe, payment ID…',
  'shell.demo': 'Demo data',
  'shell.demoHint': 'This page is not connected to an API yet and shows prototype data. Page text is in Uzbek for now.',
  'shell.env': 'Environment',
  'shell.alerts': 'Alerts',
  'shell.collapse': 'Collapse menu',
  'shell.expand': 'Expand menu',
  'shell.menu': 'Main menu',
  'shell.roles': 'Roles',
  'shell.noRole': 'no role assigned',
  'shell.logout': 'Sign out',
  'shell.pilot': 'Pilot: Tashkent',
  'shell.pilotText': 'MVP · 3 languages · iOS and Android.',
  'denied.title': 'You do not have access to this section',
  'denied.need': 'Required permission: {perm}.',
  'denied.or': ' or ',
  'denied.roles': 'Your roles: {roles}. An administrator assigns roles in Keycloak.',
  'denied.none': 'none',
  'denied.back': 'Back to dashboard',
};

/** Sidebar groups and sections (ids from the prototype NAV); Uzbek comes from the prototype itself. */
const NAV_I18N: Record<string, { ru: string; en: string }> = {
  Asosiy: { ru: 'Основное', en: 'Main' },
  Foydalanuvchilar: { ru: 'Пользователи', en: 'Users' },
  'AI Core': { ru: 'AI Core', en: 'AI Core' },
  Kontent: { ru: 'Контент', en: 'Content' },
  Tijorat: { ru: 'Коммерция', en: 'Commerce' },
  Marketing: { ru: 'Маркетинг', en: 'Marketing' },
  Qurilmalar: { ru: 'Устройства', en: 'Devices' },
  Tizim: { ru: 'Система', en: 'System' },
  dash: { ru: 'Панель управления', en: 'Dashboard' },
  cohorts: { ru: 'Аналитика', en: 'Analytics' },
  errors: { ru: 'Ошибки и оповещения', en: 'Errors and alerts' },
  users: { ru: 'Пользователи', en: 'Users' },
  privacy: { ru: 'Запросы приватности', en: 'Privacy requests' },
  tickets: { ru: 'Обращения', en: 'Tickets' },
  'ai-providers': { ru: 'Провайдеры и модели', en: 'Providers and models' },
  'ai-routes': { ru: 'Маршруты и резерв', en: 'Routes and fallback' },
  'ai-prompts': { ru: 'Промпты', en: 'Prompts' },
  'ai-release': { ru: 'Версии и релизы', en: 'Versions and releases' },
  'ai-limits': { ru: 'Лимиты и бюджет', en: 'Limits and budget' },
  'ai-voice': { ru: 'Голос', en: 'Voice' },
  'ai-knowledge': { ru: 'Знания и безопасность', en: 'Knowledge and safety' },
  cost: { ru: 'Расходы на AI', en: 'AI costs' },
  evals: { ru: 'Качество AI', en: 'AI quality' },
  recipes: { ru: 'Рецепты', en: 'Recipes' },
  account: { ru: 'Подписка и бонусы', en: 'Subscription and rewards' },
  ingredients: { ru: 'Ингредиенты', en: 'Ingredients' },
  'cms-home': { ru: 'Главная страница', en: 'Home screen' },
  'cms-content': { ru: 'Баннеры, FAQ, онбординг', en: 'Banners, FAQ, onboarding' },
  'cms-remote': { ru: 'Удалённая конфигурация', en: 'Remote config' },
  'cms-i18n': { ru: 'Переводы', en: 'Translations' },
  plans: { ru: 'Тарифы и цены', en: 'Plans and pricing' },
  payments: { ru: 'Платежи', en: 'Payments' },
  'fin-report': { ru: 'Финансовый отчёт', en: 'Financial report' },
  bonus: { ru: 'Бонусы', en: 'Rewards' },
  notif: { ru: 'Уведомления', en: 'Notifications' },
  waitlist: { ru: 'Лист ожидания', en: 'Waitlist' },
  'fryer-card': { ru: 'Карточка аэрогриля', en: 'Air fryer card' },
  oem: { ru: 'OEM/ODM', en: 'OEM/ODM' },
  iot: { ru: 'IoT-устройства', en: 'IoT devices' },
  roles: { ru: 'Роли и права', en: 'Roles and permissions' },
  staff: { ru: 'Сотрудники', en: 'Staff' },
  audit: { ru: 'Журнал аудита', en: 'Audit log' },
  'Core Admin': { ru: 'Core Admin', en: 'Core Admin' },
  keyin: { ru: 'позже', en: 'later' },
};

const DICTS: Record<Lang, Record<Key, string>> = { uz, ru, en };

function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (LANGS as readonly string[]).includes(v)) return v as Lang;
  } catch {
    /* storage blocked */
  }
  const nav = navigator.language.slice(0, 2);
  return (LANGS as readonly string[]).includes(nav) ? (nav as Lang) : 'uz';
}

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Record<string, string>) => string;
  /** Translates a prototype nav label: pass the section id or group name, with the Uzbek text as fallback. */
  tn: (idOrGroup: string, uzText: string) => string;
};
const LangCtx = createContext<Ctx | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* storage blocked */
    }
  }, []);
  const value = useMemo<Ctx>(
    () => ({
      lang,
      setLang,
      t: (key, vars) => {
        let s = DICTS[lang][key] ?? uz[key];
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
        return s;
      },
      tn: (id, uzText) => (lang === 'uz' ? uzText : (NAV_I18N[id]?.[lang] ?? uzText)),
    }),
    [lang, setLang],
  );
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

export function useT(): Ctx {
  const v = useContext(LangCtx);
  if (!v) throw new Error('useT outside LangProvider');
  return v;
}

export function LangSwitch({ dark }: { dark?: boolean }) {
  const { lang, setLang, t } = useT();
  return (
    <div className={`lang-sw ${dark ? 'dark' : ''}`} role="radiogroup" aria-label={t('lang.label')}>
      {LANGS.map((l) => (
        <button key={l} type="button" role="radio" aria-checked={lang === l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
