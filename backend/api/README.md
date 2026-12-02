# backend/api — продуктовые API-сервисы (Node.js, TypeScript)

Каждый сервис — отдельная папка со своей сборкой, Dockerfile и схемой PostgreSQL.

| Папка | Сервис | Ответственность |
|---|---|---|
| `accounts/` | Accounts | Аккаунты, идентичности, токены, согласия, роли |
| `kitchen/` | Kitchen | Каталог, продукты, состояние готовки, таймеры, избранное |
| `commerce/` | Commerce | Подписки, права, платежи, бонусный реестр |
| `operations/` | Operations | CMS, обращения, уведомления, лист ожидания, аналитика |

Состав и границы — [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md).
