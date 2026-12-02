# Keycloak

Образ Keycloak 26.4 с двумя realm и расширением `accounts-login-ticket`.

| Realm | Кто | Вход | Токены |
|---|---|---|---|
| `customers` | клиенты мобильного приложения | только через Accounts (login ticket, direct grant клиента `accounts`) | RS256, access 5 мин, refresh 30 дней idle с ротацией, повтор refresh завершает сессию |
| `staff` | сотрудники Core Admin | пароль + TOTP обязательно (настройка TOTP при первом входе), PKCE, без direct grant, защита от перебора | RS256, access 5 мин, ротация refresh, сессия 30 мин idle / 10 ч |

Роли `staff` повторяют матрицу прототипа Core Admin: `SUPER_ADMIN`, `ADMIN`, `PRODUCT_MANAGER`, `AI_MANAGER`, `AI_ENGINEER`, `CONTENT_MANAGER`, `FINANCE_MANAGER`, `MARKETING_MANAGER`, `SUPPORT_MANAGER`, `HARDWARE_MANAGER`, `INTEGRATION_MANAGER`, `ANALYST`, `VIEWER`.

Аудитории: `ai-kitchen-api` (клиентские токены) и `ai-kitchen-admin-api` (токены сотрудников). Gateway проверяет подпись по JWKS realm, issuer и audience.

## login-ticket

`login-ticket/` — Maven-модуль (Java 21) с одним authenticator для direct grant. Он принимает параметр `login_ticket`: компактный JWS ES256 с `typ: login-ticket+jwt`, `iss` (по умолчанию `accounts`), `aud` = имя realm, `sub`, `jti`, `device_id`, `amr`, сроком не больше 60 секунд. `jti` записывается в single-use store кластера, повтор отклоняется. Отсутствующий пользователь создаётся с id = `sub`. `device_id` и способ входа попадают в заметки сессии и в claims `device_id`, `login_method`.

Публичный ключ задаётся опцией сервера, а не realm: `KC_SPI_AUTHENTICATOR__ACCOUNTS_LOGIN_TICKET__PUBLIC_KEY` (SPKI, PEM или base64). В Kubernetes — из OpenBao.

## Импорт

`realms/*.json` импортируются при старте (`--import-realm`, существующие realm не перезаписываются). Плейсхолдеры: `ACCOUNTS_KEYCLOAK_CLIENT_SECRET`, `STAFF_ADMIN_REDIRECT_URI`.

Первого сотрудника создайте в консоли администратора (`http://localhost:8080/admin`, пользователь `admin`, пароль `KEYCLOAK_ADMIN_PASSWORD` из `.env`) в realm `staff` и назначьте роль. При первом входе Keycloak потребует настроить TOTP.
