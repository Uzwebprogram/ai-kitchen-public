# Operations

Опубликованный контент приложения (CMS), лист ожидания аэрогриля и согласия, обращения в поддержку, уведомления листу ожидания. Порт 3400, доступ только через API gateway (`X-Internal-Token`). Контракт — [contracts/openapi/operations.json](../../../contracts/openapi/operations.json).

## Что делает

- **Контент** (`GET /v1/content/{home|device_card|app_config}`): только опубликованная версия, тексты на языке запроса. `app_config` содержит минимальную версию приложения, режим техработ и флаги функций.
  - Админка: черновик → публикация → откат (публикуется копия старой версии как новая).
  - Каждый текст обязан иметь uz, ru и en, иначе `TRANSLATION_MISSING`.
  - Одновременное сохранение защищено `base_version` (`VERSION_CONFLICT`).
  - Публикация и откат пишутся в аудит.
  - Стартовый контент из прототипа лежит в `seed/cms.json`, `npm run seed`.
- **Лист ожидания** (`PUT/GET/DELETE /v1/me/waitlist`): одна запись на аккаунт. Повторная заявка обновляет запись, а не дублирует её (FR-MOB-07).
  - Согласие хранится по цели (`device_launch`, `marketing`) и каналу (`push`, `sms`, `telegram`) с версией текста и временем (FR-CON-01).
  - Смена каналов закрывает лишние согласия. Выход из листа отзывает все согласия.
- **Уведомления**: кампания ставит в очередь только людей с активным согласием на цель и канал.
  - Перед каждой отправкой согласие проверяется заново, поэтому отзыв после постановки в очередь останавливает сообщение (`skipped_no_consent`).
  - Отправку делает фоновый диспетчер каждые `NOTIFY_DISPATCH_INTERVAL_MS` (5 с, `0` выключает).
  - Пока подключён только адаптер-журнал: провайдеры SMS, push и Telegram выбираются по D01/D04.
- **Обращения**: клиент открывает обращение и отвечает в нём. Тип payment/account сразу получает приоритет high.
  - Сотрудник видит очередь (сначала срочные) и меняет статус, приоритет и ответственного с оптимистической блокировкой.
  - Каждое изменение пишется в историю. Внутренние заметки клиент не видит.
  - Ответ клиента снова открывает решённое обращение. В закрытое писать нельзя.
- **Лист ожидания в админке**: список с маскированным телефоном и статистика (по городам, каналам, дням по Asia/Tashkent).
  - Экспорт отдаёт только людей с активным согласием на выбранную цель.
  - Цель, причина, фильтры и число строк пишутся в аудит.

## Роли

| Действие | Роли |
|---|---|
| Контент: просмотр, черновик, публикация, откат | SUPER_ADMIN, ADMIN, PRODUCT_MANAGER, CONTENT_MANAGER, MARKETING_MANAGER |
| Обращения | SUPER_ADMIN, ADMIN, PRODUCT_MANAGER, SUPPORT_MANAGER |
| Лист ожидания: список и статистика | SUPER_ADMIN, ADMIN, PRODUCT_MANAGER, MARKETING_MANAGER, HARDWARE_MANAGER, ANALYST, VIEWER |
| Экспорт листа | SUPER_ADMIN, ADMIN, MARKETING_MANAGER |
| Уведомления | SUPER_ADMIN, ADMIN, MARKETING_MANAGER |

## Ещё не сделано

Реальные провайдеры доставки, шаблоны и расписания, проекции аналитики и аудита из других сервисов, запросы на удаление данных.

## Локально

```bash
cd backend/api/operations && npm ci
PGHOST=localhost PGUSER=operations_owner PGPASSWORD=… PGDATABASE=operations OPERATIONS_APP_ROLE=operations_app npm run migrate
PGHOST=localhost PGUSER=operations_owner PGPASSWORD=… PGDATABASE=operations npm run seed
PGHOST=localhost PGUSER=operations_app PGPASSWORD=… PGDATABASE=operations npm test
```
