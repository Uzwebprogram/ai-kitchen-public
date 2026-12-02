# Commerce

Подписка Free/Premium, покупки в магазинах приложений, события провайдера и бонусный реестр. Порт 3300, доступ только через API gateway (`X-Internal-Token`). Контракт — [contracts/openapi/commerce.json](../../../contracts/openapi/commerce.json).

## Что делает

- **Тарифы** (`GET /v1/plans`): активная версия цены каждого плана и лимиты Free/Premium. Цены 49 000 и 399 000 сум, 7 дней пробного периода у годового — образцы из прототипа до решения D03.
- **Подписка** (`GET /v1/me/subscription`): `tier`, статус (`trialing`, `active`, `expired`, `revoked`), `will_renew` и права. Доступ есть, пока статус `trialing`/`active` и период не закончился.
- **Покупка**: `POST /v1/me/purchases` создаёт ожидающую покупку. Её `app_account_token` уходит в магазин (Apple `appAccountToken`, Google `obfuscatedAccountId`). Приложение опрашивает `GET /v1/me/purchases/{id}`. Право меняется только по проверенному событию магазина.
- **События магазина** (`POST /v1/webhooks/{provider}`): подпись `X-Commerce-Signature: t=<unix>,v1=<HMAC-SHA256("t.body")>`, окно 5 минут. Событие хранится один раз по `(provider, event_id)`. Событие старше последнего применённого записывается как `stale` и не откатывает состояние. Событие без аккаунта хранится как `unmatched` для сверки. Изменение доступа пишет `EntitlementChanged` в outbox в той же транзакции.
- **Тестовый магазин**: при `COMMERCE_TEST_STORE=on` приложение подтверждает свою `test`-покупку через `POST /v1/me/purchases/{id}/test-confirm`. Только для локального демо, в Compose включено по умолчанию.
- **Бонусы**: приветственные 500 при первом обращении, реферал 500 обоим после первого готового блюда приглашённого, 50 за блюдо. Списание (`premium_discount`, `ai_credits`) делает условный `UPDATE ... WHERE balance >= amount`, поэтому два одновременных списания не уводят баланс в минус. Каждое начисление защищено ключом `dedupe_key`.
- **Админка**: просмотр аккаунта (SUPER_ADMIN, ADMIN, FINANCE_MANAGER, SUPPORT_MANAGER), корректировка с причиной и сторно начисления (SUPER_ADMIN, FINANCE_MANAGER), с записью в `audit_log`.
- `POST /internal/v1/bonus/recipe-completed` вызывает Kitchen, когда появятся сессии готовки. Gateway этот путь не публикует.

Команды с побочным эффектом требуют `Idempotency-Key`. Повтор с тем же телом в течение 24 ч возвращает сохранённый результат, включая сохранённую ошибку вроде 409. Другое тело получает 422.

## Ещё не сделано

Адаптеры App Store Server Notifications v2 и Google Play RTDN (сейчас включён только провайдер `test`), проверка чека при восстановлении, истечение бонусов, публикация outbox в брокер.

## Локально

```bash
./infra/dev/gen-env.sh   # для существующего .env добавьте COMMERCE_OWNER_PASSWORD, COMMERCE_APP_PASSWORD, COMMERCE_WEBHOOK_SECRET_TEST
docker compose up --build
```

Тесты на реальном PostgreSQL:

```bash
cd backend/api/commerce && npm ci
PGHOST=localhost PGUSER=commerce_owner PGPASSWORD=… PGDATABASE=commerce COMMERCE_APP_ROLE=commerce_app npm run migrate
PGHOST=localhost PGUSER=commerce_app PGPASSWORD=… PGDATABASE=commerce npm test
```
