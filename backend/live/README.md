# backend/live — потоковые и долгоживущие соединения (Go)

| Папка | Сервис | Ответственность |
|---|---|---|
| `live-gateway/` | Live Gateway | WebSocket, возобновление, backpressure, отмена речи |
| `device-control/` | Device Control · P3 | Отдельный IoT-контур после допуска устройств |

Состав и границы — [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md).
