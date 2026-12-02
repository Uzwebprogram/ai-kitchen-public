# Kitchen (Node.js, TypeScript)

Каталог, рецепты, подбор рецептов по продуктам, избранное и публикация рецептов сотрудниками. Контракт — [contracts/openapi/kitchen.json](../../../contracts/openapi/kitchen.json).

- Доступен только через API gateway: каждый вызов `/v1` должен нести `X-Internal-Token`. Gateway проверяет JWT Keycloak и передаёт вызывающего в `X-Account-Id` (клиент) или `X-Staff-Id` + `X-Staff-Roles` (сотрудник).
- Тексты хранятся в jsonb `{uz, ru, en}` и отдаются на языке из `Accept-Language` (по умолчанию uz). Уровни, единицы и аллергены переводятся по кодам.
- Подбор (`POST /v1/recipes/match`) считает только продукты, которые не являются базовыми запасами (соль, масло, специи).
- Публикация: смотреть черновики могут `SUPER_ADMIN`, `ADMIN`, `PRODUCT_MANAGER`, `CONTENT_MANAGER`, публиковать и скрывать — `SUPER_ADMIN`, `ADMIN`. Каждое действие пишется в `kitchen.audit_log`.
- Миграции (`npm run migrate`) и демо-каталог (`npm run seed`, 8 блюд прототипа на трёх языках) запускаются под владельцем схемы `kitchen`; сервис работает под `kitchen_app` (только DML).

Тесты: `PGHOST=localhost PGUSER=kitchen_app PGPASSWORD=... PGDATABASE=kitchen npm test` на базе после migrate + seed.
