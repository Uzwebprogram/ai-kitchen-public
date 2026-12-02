# frontend/core-admin — Core Admin (React, TypeScript)

Vite + React 19 + TypeScript + React Router. Дизайн — `admin-prototype.html` (59 экранов, роли).

## Запуск

Нужен локальный стек (Keycloak на :8080 с realm `staff`).

```sh
cd frontend/core-admin
npm install
npm run dev          # http://localhost:5173 (порт совпадает с redirect URI клиента core-admin)
```

Настройки — `.env.example` (`VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID`, `VITE_APP_ENV`).

### Сотрудник для локальной разработки

```sh
./infra/dev/create-staff-user.sh                          # admin.dev, роль SUPER_ADMIN
./infra/dev/create-staff-user.sh support.dev SUPPORT_MANAGER
```

Пароль дописывается в корневой `.env` (`STAFF_<USERNAME>_PASSWORD`, файл в .gitignore). При первом входе Keycloak попросит подключить TOTP: отсканируйте QR в приложении-аутентификаторе или нажмите «Unable to scan?», сохраните ключ в `.env` как `STAFF_<USERNAME>_TOTP_SECRET` и получайте код командой `node infra/dev/totp.mjs STAFF_ADMIN_DEV_TOTP_SECRET`.

## Вход

Authorization Code + PKCE (S256) через `keycloak-js`, публичный клиент `core-admin`, realm `staff`: пароль + TOTP обязательно, защита от перебора, direct grant выключен — поэтому пароль вводится на странице Keycloak, а не в приложении. Токены только в памяти, обновляются перед истечением (access 5 минут); после перезагрузки страницы сессия восстанавливается через `check-sso`. Выход — `keycloak.logout()`.

## Языки

Узбекский, русский, английский. Переключатель UZ / RU / EN — в правом верхнем углу страницы входа и в верхней панели; выбор хранится в браузере (`src/i18n.tsx`). Язык передаётся в Keycloak как `ui_locales`, поэтому страницы пароля и TOTP открываются на нём же: русский и английский есть в Keycloak, узбекский — тема `infra/keycloak/themes/aikitchen` (realm `staff`: `supportedLocales` uz/ru/en, по умолчанию uz). Для уже запущенного локального Keycloak один раз выполните `./infra/dev/update-local-keycloak-i18n.sh`. Оболочка (меню, шапка, вход, «нет доступа») переведена; тела страниц прототипа пока на узбекском и переводятся вместе с переписыванием на API.

## Роли

Роли realm `staff` из токена (`realm_access.roles`) сопоставляются с матрицей прав прототипа (`ROLES` на экране «Rollar va ruxsatlar»). Права нескольких ролей объединяются. Меню показывает только разделы, к которым есть доступ (`src/auth/roles.ts`, `SECTION_PERMS`), прямой переход по URL в закрытый раздел показывает «Ruxsat yoʻq». Кнопки внутри страниц блокируются по тем же правам. Это только интерфейс: проверка прав остаётся на сервере (gateway и сервис-владелец).

## Страницы

Оболочка (вход, меню, верхняя панель, роли, навигация) — React. Тела страниц пока рендерятся из прототипа с демо-данными: `npm run extract-prototype` извлекает стили и рендереры из `admin-prototype.html` в `src/prototype/*.generated.*`. Такие страницы помечены «Demo maʼlumotlar». По мере появления API (Accounts, Kitchen, Commerce, Operations, AI Core) страница переписывается на React-компоненты с реальными данными и убирается из прототипа.

Проверки: `npm run typecheck`, `npm run build`.
