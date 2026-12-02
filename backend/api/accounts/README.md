# Accounts (Node.js, TypeScript)

Проверяет первый фактор входа клиента и получает сессию у Keycloak (realm `customers`). Сейчас реализован SMS OTP с тестовым адаптером; Telegram, Google и Apple подключаются по той же схеме. Решение и альтернативы — [ADR-001](../../../docs/adr/ADR-001-auth.md), контракт — [contracts/openapi/accounts.json](../../../contracts/openapi/accounts.json).

## Как выдаются токены

1. `POST /v1/auth/otp` создаёт challenge (UUID v7). SMS не отправляется: тестовый адаптер принимает `TEST_SMS_CODE`.
2. `POST /v1/auth/otp/verify` атомарно расходует код и находит или создаёт аккаунт.
3. Accounts подписывает одноразовый **login ticket** (ES256, 30 с, `sub` = `account_id`, `device_id`, `amr`) и обменивает его на токены через direct grant клиента `accounts`. В Keycloak билет проверяет расширение [`accounts-login-ticket`](../../../infra/keycloak/login-ticket): подпись, issuer, audience = realm, срок и однократность `jti`. Пользователь Keycloak создаётся с id = `account_id`, поэтому `sub` в JWT совпадает с аккаунтом.
4. Клиент получает JWT RS256 Keycloak: access 5 минут, refresh 30 дней с ротацией на каждом обновлении. Повтор старого refresh завершает сессию.
5. `POST /v1/auth/refresh` и `POST /v1/auth/logout` проксируют к Keycloak с секретом клиента; мобильное приложение не ходит в Keycloak напрямую.

## Профиль и пользователи

- `GET/PATCH /v1/me/profile`: имя, опыт, цели, диета, аллергии (коды аллергенов Kitchen), `version` для защиты от перезаписи (409 `VERSION_CONFLICT`).
- `GET /v1/admin/users`, `GET /v1/admin/users/{id}`, `POST .../block|unblock` с причиной и аудитом (`accounts.audit_log`). Телефон маскируется без `users.pii` (SUPER_ADMIN, ADMIN).
- Заблокированный аккаунт не получает новую сессию и не обновляет токены (403 `ACCOUNT_BLOCKED`); уже выданный access живёт до 5 минут.
- Эти маршруты принимают вызовы только от API gateway (`INTERNAL_TOKEN`, личность в `X-Account-Id` / `X-Staff-Id`, `X-Staff-Roles`). Подробности: [docs/handoff/profile-inbox.md](../../../docs/handoff/profile-inbox.md).

## Соглашения шаблона

- Поля snake_case, идентификаторы UUID v7.
- Ошибка: `{"error":{"code","message","details","request_id","retryable"}}`, заголовок `X-Request-Id`.
- `error.message` на языке из `Accept-Language` (`uz`, `ru`, `en`, по умолчанию `uz`), ответ несёт `Content-Language` и `Vary: Accept-Language`. Тексты — `src/i18n.ts`; логика клиента опирается на `code`.
- `Idempotency-Key` на `otp` и `otp/verify`: 24 часа, другое тело — `422 IDEMPOTENCY_CONFLICT`. Ретраибельные ответы (429, 503) не кэшируются. Ключ хранится только как HMAC, токены в кэше повторов зашифрованы ключом, производным от секрета сервиса и самого Idempotency-Key.
- `Retry-After` всегда равен `error.details.retry_after_seconds` и считается от реального оставшегося времени.
- Если Keycloak недоступен, транзакция откатывается: код не расходуется, ответ `503 SERVICE_UNAVAILABLE` с `retryable: true`.
- Миграции применяет отдельный job (`node src/migrate.ts`) под владельцем схемы `accounts`; сервис работает под ролью только с DML.

Idempotency и rate limit живут здесь в PostgreSQL до появления API gateway; затем переезжают в gateway на Redis.

## Локальный запуск

```sh
./infra/dev/gen-env.sh            # .env со случайными секретами и ключом билета
docker compose up --build         # PostgreSQL, Keycloak (:8080), Redis, сервисы, gateway (:8000)
```

Тесты на поднятом стеке (Node 24):

```sh
cd backend/api/accounts && npm ci && npm run typecheck
set -a; . ../../../.env; set +a
PGHOST=localhost PGUSER=accounts_app PGPASSWORD=$ACCOUNTS_APP_PASSWORD PGDATABASE=accounts \
KEYCLOAK_URL=http://localhost:8080 KEYCLOAK_CLIENT_SECRET=$ACCOUNTS_KEYCLOAK_CLIENT_SECRET npm test
```

## Переменные

| Имя | Назначение |
|---|---|
| `PG*` | Подключение к PostgreSQL (роль сервиса) |
| `ACCOUNTS_SECRET` | HMAC-секрет, не короче 32 символов |
| `SMS_MODE`, `TEST_SMS_CODE` | Пока поддерживается только `test` и шестизначный код |
| `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET` | Клиент `accounts` в realm `customers` |
| `TICKET_PRIVATE_KEY` | EC P-256, PEM или base64 PKCS#8; публичная часть задаётся Keycloak |
| `OTP_TTL_SECONDS`, `OTP_RESEND_SECONDS`, `OTP_MAX_ATTEMPTS`, `OTP_PHONE_HOURLY_LIMIT`, `OTP_SOURCE_LIMIT` | Лимиты OTP (окончательные значения — ТЗ D04) |
| `INTERNAL_TOKEN` | Общий токен с API gateway для профиля и админ-маршрутов (не короче 32 символов) |
| `TRUST_PROXY_HOPS` | Сколько доверенных прокси перед сервисом, для источника из `X-Forwarded-For` |
