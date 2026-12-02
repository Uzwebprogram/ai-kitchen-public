# frontend/mobile-app — мобильное приложение (React Native, Expo)

Expo SDK 58, React Native 0.88, TypeScript, Expo Router. Дизайн — `prototype.html` (бренд: тёмно-зелёный + лайм, Poppins/Inter, вращающееся колесо «Bugungi maxsus»).

## Запуск

Нужен локальный стек из корня репозитория (Accounts на :3100, Keycloak на :8080).

```sh
cd frontend/mobile-app
npm install
npx expo start --ios        # iOS-симулятор (Expo Go)
npx expo start --android    # Android-эмулятор
```

Адрес Accounts берётся из `EXPO_PUBLIC_ACCOUNTS_URL` (см. `.env.example`). По умолчанию: `http://localhost:3100` на iOS-симуляторе и `http://10.0.2.2:3100` на Android-эмуляторе. На телефоне укажите адрес Mac в локальной сети.

В тестовом режиме SMS не отправляется: код — `TEST_SMS_CODE` из корневого `.env`.

Проверки: `npm run typecheck`.

## Языки

Узбекский (латиница), русский, английский. При первом запуске первый экран — выбор языка (`src/app/(auth)/language.tsx`); выбор хранится на устройстве и меняется в профиле и в онбординге. Строки — `src/i18n/strings.ts`, хук `useT()`. Язык уходит в Accounts заголовком `Accept-Language`, поэтому `error.message` приходит уже на нём; сетевые ошибки клиент переводит сам. Названия блюд, категорий и уровней демо-каталога переведены, тексты ингредиентов и шагов — пока демо на узбекском до Kitchen API.

## Вход

1. `POST /v1/auth/otp` — номер нормализуется до E.164 (`+998XXXXXXXXX`), `Idempotency-Key` на каждую попытку; при обрыве сети запрос повторяется с тем же ключом.
2. `POST /v1/auth/otp/verify` с `device_id` (UUID, создаётся один раз на установку). Ответ — токены Keycloak realm `customers`.
3. Refresh-токен хранится в Keychain/Keystore (`expo-secure-store`), access — только в памяти. Обновление через `POST /v1/auth/refresh`, параллельные обновления схлопываются в одно (повтор старого refresh в Keycloak завершает сессию).
4. Выход — `POST /v1/auth/logout` и очистка хранилища.

Ошибки показываются по `error.code` (локализация на клиенте, контракт `contracts/openapi/accounts.json`).

## Что сделано и что дальше

| Экран | Статус |
|---|---|
| Приветствие, способы входа, телефон, SMS-код | работает с Accounts |
| Telegram / Google / Apple | экран-заглушка, ждёт адаптеров Accounts |
| Язык и опыт, вкусы и аллергии (онбординг для нового аккаунта) | локально на устройстве, ждёт API профиля |
| Главная, «Bugungi maxsus» (колесо), каталог, рецепт, сохранённые, профиль | демо-данные из прототипа, ждут Kitchen API |
| Сканер, Live Cooking, Premium, бонусы, аэрогриль | следующие итерации (AI Core, Commerce) |

## Структура

```
src/app/            маршруты Expo Router: (auth) — вход, (app) — после входа
src/api/            клиент Accounts
src/auth/           сессия, SecureStore, device_id
src/components/     UI-кит, иконки и иллюстрации блюд из прототипа
src/data/           prototype.generated.ts — иллюстрации и демо-каталог, извлечённые из prototype.html
src/theme/          цвета, шрифты, тени
```
