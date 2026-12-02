# Operations: frontend/mobile ulash uchun kontrakt

Branch: `claude/project-thread-0r91qa` (PR #4). Kontrakt: `contracts/openapi/operations.json`. Base URL: `http://localhost:8000` (gateway). `Accept-Language: uz|ru|en`.

## Mobil ekranlar
- **Ilova ochilganda:** `GET /v1/content/app_config` → `content.min_version.ios|android`, `content.maintenance.active` + `message`, `content.flags` (masalan `fryer_card`). Versiya past bo'lsa, yangilash ekranini ko'rsating. maintenance yoqilgan bo'lsa, xabarni chiqaring.
- **Bosh sahifa:** `GET /v1/content/home` → `greeting`, `banners[]` (`id`, `action`: premium|device, `image`, `title`, `subtitle`), `sections`.
- **Aerogril kartasi:** `GET /v1/content/device_card` → `badge`, `title`, `subtitle`, `features[]`, `faq[]` (`q`, `a`), `consent` (`text_version` va ikki checkbox matni), `cities[]`.
- **Kutish ro'yxati formasi:**
  - `GET /v1/me/waitlist` → `joined`, `entry`, `consents`. `joined` true bo'lsa, tugma "Arizani yangilash" bo'ladi.
  - Yuborish: `PUT /v1/me/waitlist {name, phone, city, channels:["push"|"sms"|"telegram"], device_launch_consent:true, marketing_consent, text_version}`. `text_version` ni device_card dagi `consent.text_version` dan oling.
  - Telefon 9 raqam yoki +998 bilan, probel va chiziqcha mumkin.
  - Qayta yuborish dublikat yaratmaydi.
  - Chiqish: `DELETE /v1/me/waitlist`.
- **Yordam / murojaatlar:**
  - `GET /v1/me/tickets` → ro'yxat.
  - `POST /v1/me/tickets {type: recipe|payment|app|account|device|other, subject, message}`, `Idempotency-Key` bilan.
  - `GET /v1/me/tickets/{id}` → xabarlar.
  - `POST /v1/me/tickets/{id}/messages {message}`, `Idempotency-Key` bilan.
  - Statuslar: open, in_progress, waiting_customer (javobingiz kutilmoqda), resolved, closed.

## Core Admin sahifalari
- **Bosh sahifa / Banner, FAQ / Masofaviy konfiguratsiya:**
  - `GET /v1/admin/content/{home|device_card|app_config}` → `draft`, `published` (xom `{uz,ru,en}` matnlar bilan), `history`.
  - Saqlash: `PUT .../draft {body, base_version}`.
  - Nashr: `POST .../publish {}`.
  - Orqaga qaytarish: `POST .../versions/{v}/publish {}`.
  - Xatolar: `TRANSLATION_MISSING` (`details.field` va `details.lang`), `VERSION_CONFLICT`.
- **Murojaatlar:**
  - Navbat: `GET /v1/admin/tickets?status&type&priority&assignee_id&account_id&limit&cursor` → `items`, `counts`, `next_cursor`.
  - Murojaat: `GET /v1/admin/tickets/{id}` → `history` va ichki eslatmalar bilan.
  - O'zgartirish: `PATCH {status, priority, assignee_id, version}`.
  - Javob yoki ichki eslatma: `POST .../messages {message, internal}`.
  - Foydalanuvchi profilidagi "Murojaatlar" tabi uchun `?account_id=` filtridan foydalaning.
- **Kutish ro'yxati:**
  - `GET /v1/admin/waitlist?city&channel` → telefon yashirilgan.
  - `GET /v1/admin/waitlist/stats` → active, by_city, by_channel, joined_per_day.
  - Eksport: `POST /v1/admin/waitlist/exports {purpose, reason, city?, channel?}`. Faqat SUPER_ADMIN, ADMIN va MARKETING_MANAGER uchun, auditga yoziladi.
- **Bildirishnomalar:**
  - `GET /v1/admin/notifications`.
  - Yangi: `POST {purpose, channel, title:{uz,ru,en}, body:{uz,ru,en}}` → `queued`.
  - Hisobot: `GET /v1/admin/notifications/{id}` → queued, sent, skipped_no_consent, failed.
  - Hozircha xabarlar haqiqatda yuborilmaydi (log adapter).

## Lokal ishga tushirish
`.env` ga ikkita kalit qo'shing (yoki `infra/dev/gen-env.sh` ni qayta ishga tushiring): OPERATIONS_OWNER_PASSWORD, OPERATIONS_APP_PASSWORD.
Postgres hajmi oldin yaratilgan bo'lsa, operations bazasi init skriptida avtomatik yaratilmaydi. Bunday holda `docker compose down -v` qiling, yoki operations_owner/operations_app rollari va operations bazasini qo'lda yarating.
Keyin `docker compose up --build`. operations-migrate boshlang'ich kontentni ham yuklaydi.

`infra/dev/run-local.sh` (frontend branchida) ga Operations ni qo'shish kerak:
- `backend/api/operations` ni `PORT=3400`, `INTERNAL_TOKEN`, `PG*=operations_app`, `NOTIFY_DISPATCH_INTERVAL_MS=5000` bilan ishga tushiring.
- Oldin migrate va seed ni `operations_owner` bilan bajaring.
- Gateway ga `OPERATIONS_URL=http://localhost:3400` bering.

Bu o'zgaruvchi berilmasa ham gateway ishlaydi, faqat Operations yo'llari 503 qaytaradi.
