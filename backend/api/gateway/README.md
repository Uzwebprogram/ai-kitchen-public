# API gateway (Node.js, TypeScript)

Единственная публичная точка входа: REST `/v1` для мобильного приложения и Core Admin (локально `http://localhost:8000`).

| Маршрут | Сервис | Токен |
|---|---|---|
| `/v1/auth/*` | Accounts | не нужен |
| `/v1/catalog/*`, `/v1/recipes*` | Kitchen | необязателен (с ним — `is_favorite`) |
| `/v1/me/favorites*` | Kitchen | клиентский (realm `customers`, audience `ai-kitchen-api`) |
| `/v1/admin/recipes*` | Kitchen | сотрудника (realm `staff`, audience `ai-kitchen-admin-api`) |
| `/v1/plans` | Commerce | не нужен |
| `/v1/me/subscription*`, `/v1/me/purchases*`, `/v1/me/bonus*` | Commerce | клиентский |
| `/v1/webhooks/{provider}` | Commerce | не нужен; Commerce проверяет подпись `X-Commerce-Signature` |
| `/v1/admin/commerce/*` | Commerce | сотрудника |
| `/v1/content/{key}` | Operations | не нужен |
| `/v1/me/waitlist`, `/v1/me/tickets*` | Operations | клиентский |
| `/v1/admin/content*`, `/v1/admin/tickets*`, `/v1/admin/waitlist*`, `/v1/admin/notifications*` | Operations | сотрудника |

- JWT RS256 проверяется по JWKS realm (кэш, повторная загрузка при новом `kid`): подпись, `iss`, `aud`, `exp`. Неверный токен — `401 AUTH_INVALID_TOKEN`, даже там, где токен необязателен.
- Сервисам передаются только разрешённые заголовки, плюс `X-Internal-Token`, `X-Request-Id` и личность вызывающего. Заголовки личности от клиента отбрасываются.
- Лимиты в Redis, окно в минуту: по IP (`RATE_LIMIT_IP_PER_MINUTE`, 300) и по субъекту токена (`RATE_LIMIT_SUBJECT_PER_MINUTE`, 120). Ответ `429 RATE_LIMITED` с `Retry-After`. Если Redis недоступен, запросы проходят (с записью в лог).
- CORS только для `CORS_ORIGINS` (Core Admin).
- Ошибки gateway на uz/ru/en в общем конверте `{"error":{code,message,details,request_id,retryable}}`.

Между gateway и сервисами пока HTTP JSON, как в docs/ARCHITECTURE.md; gRPC внутри — отдельным шагом, когда появятся вызовы сервис-сервис.
