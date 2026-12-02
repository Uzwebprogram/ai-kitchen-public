# Pishirish sessiyalari: mobil ulash uchun kontrakt

Branch: `claude/project-thread-0r91qa` (PR #4). Kontrakt: `contracts/openapi/kitchen.json` (`/v1/me/cooking-sessions`). Base URL: `http://localhost:8000` (gateway), customer token, `Accept-Language: uz|ru|en`.

Haqiqiy holat serverda (Kitchen) saqlanadi. Ilova, keyinroq esa jonli yordamchi faqat amal taklif qiladi.

## Boshlash
- `POST /v1/me/cooking-sessions {session_id, recipe_id, start_step?, products?}`
  - `session_id` ni ilova o'zi yaratadi (UUID). Tarmoq uzilib qayta yuborilsa, o'sha sessiya qaytadi (200), yangisi ochilmaydi (201).
  - **Boshidan:** `start_step` ni yubormang.
  - **O'rtadan:** foydalanuvchi qaysi bosqichda ekanini tasdiqlagach, `start_step: N` yuboring. `start_mode: middle` bo'ladi va oldingi qadamlar bajarilgan hisoblanadi. Taxmin xato bo'lsa, `go_to` bilan tuzatiladi va sessiya qayta boshlanmaydi.
  - `products`: skanerlash yoki qo'lda tanlangan mahsulot sluglari.
- Javob (snapshot): `id`, `recipe`, `status`, `start_mode`, `current_step`, `completed_steps`, `products`, `version`, `steps[]` (sessiya boshlangandagi retsept qadamlari), `timers[]`, `server_time`.

## Amallar
- `POST /v1/me/cooking-sessions/{id}/actions {action_id, base_version, type, ...}`
  - `action_id`: har bir bosish uchun yangi UUID. Qayta yuborilsa ikki marta qo'llanmaydi, javobda `applied: false` keladi.
  - `base_version`: siz ko'rgan `version`. Boshqa qurilma oldin o'zgartirgan bo'lsa, 409 `VERSION_CONFLICT` qaytadi va `details.session` da haqiqiy holat keladi. Ekranni shu holatdan qayta chizing.
  - Javob: `{applied, session}`.
- `type` lar:
  - `advance`: keyingi qadamga o'tish, joriy qadam bajarilgan hisoblanadi.
  - `back`: oldingi qadamga qaytish.
  - `go_to {step}`: tuzatish. Undan oldingi qadamlar bajarilgan, keyingilari bajarilmagan bo'ladi.
  - `start_timer {seconds?, label?}`: `seconds` berilmasa, qadamning `timer_seconds` qiymati olinadi.
  - `cancel_timer {timer_id}`.
  - `set_products {products}`.
  - `pause`: taymerlar to'xtamaydi.
  - `resume`.
  - `finish`: hamma qadamlar bajarilgan hisoblanadi va bonus uchun hodisa yoziladi.
  - `abandon`.
- Pauzadagi sessiya faqat `resume`, `abandon` va `cancel_timer` ni qabul qiladi. Tugagan sessiyaga har qanday amal 409 `SESSION_CLOSED` qaytaradi.

## Qaytish va oflayn
- Ilova ochilganda yoki tarmoq tiklanganda `GET /v1/me/cooking-sessions?status=active,paused` va `GET /v1/me/cooking-sessions/{id}` ni chaqiring.
- Taymerni `ends_at` dan hisoblab ko'rsating. Muddati o'tgan bo'lsa, `status: expired` keladi, uni "taymer tugadi" deb belgilang.
- Oflayn paytda oxirgi snapshot va taymerni ko'rsating. Yuborilmagan amallarni alohida belgilang, tarmoq qaytganda o'sha `action_id` va `base_version` bilan yuboring.
