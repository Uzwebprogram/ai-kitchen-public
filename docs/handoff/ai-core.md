# AI Core: frontend/mobile ulash uchun kontrakt

Branch: `claude/project-thread-0r91qa` (PR #4). Kontraktlar: `contracts/openapi/kitchen.json` (`POST /v1/scans`) va `contracts/openapi/ai.json` (admin). Base URL: `http://localhost:8000` (gateway). `Accept-Language: uz|ru|en`.

Mijoz AI Core ga to'g'ridan-to'g'ri murojaat qilmaydi. Skanerlash Kitchen orqali o'tadi, jonli pishirish esa keyinroq Go Live Gateway orqali bo'ladi.

## Mobil: mahsulotlarni skanerlash
- `POST /v1/scans {image_base64}`, customer token bilan.
  - Har bir rasm uchun yangi `Idempotency-Key` (UUID) yuboring. Qayta yuborishda o'sha kalitni ishlating: natija qaytadan hisoblanmaydi va limitdan ikki marta yechilmaydi.
  - Rasmni qurilmada kichraytiring (uzun tomoni taxminan 1024 px, JPEG). Base64 dan keyin ko'pi bilan 2 MB.
- Javob: `scan_id`, `status`, `reason`, `allowed_mode`, `products[]`, `recipes[]`.
  - `products[]`: `id`, `slug`, `name`, `icon`, `confidence` (0..1). Eng ishonchlisi birinchi. Faqat katalogdagi mahsulotlar keladi.
  - `recipes[]`: `/v1/recipes/match` bilan bir xil shakl.
- `status` bo'yicha ekran:
  - `ok`: topilgan mahsulotlarni belgilangan holda ko'rsating. Foydalanuvchi olib tashlashi yoki qo'shishi mumkin, keyin `/v1/recipes/match`.
  - `clarify` (`reason`: `nothing_recognised` yoki `invalid_format`): "Aniqlay olmadim" deb, qo'lda tanlash ro'yxatini oching.
  - `degraded` (`reason: providers_unavailable`, `allowed_mode: manual`): AI vaqtincha ishlamayapti. Qo'lda tanlashni oching. Bu urinish limitdan yechilmaydi.
- Xatolar:
  - 429 `QUOTA_EXCEEDED`: oylik limit tugadi. `details`: `limit`, `used`, `period` (YYYY-MM), `allowed_mode: manual`. Qo'lda tanlash va Premium taklifini ko'rsating. Free: oyiga 10 skan, Premium: cheksiz (Commerce huquqlari bo'yicha).
  - 400 `VALIDATION_ERROR` (`details.field: image_base64`, `max_bytes`): rasm noto'g'ri yoki juda katta.
  - 503 `SERVICE_UNAVAILABLE` (retryable): keyinroq urinib ko'ring yoki qo'lda tanlang.

## Core Admin: AI sozlamalari va xarajatlar
- **Konfiguratsiyalar ro'yxati:** `GET /v1/admin/ai/configs` → har bir funksiya (`scan.products`, `cooking.step`) uchun `published` va `draft`. Ko'rish: SUPER_ADMIN, ADMIN, AI_MANAGER, AI_ENGINEER, PRODUCT_MANAGER.
- **Funksiya sahifasi:** `GET /v1/admin/ai/configs/{feature}` → `versions[]` (oxirgi 20) va `evaluations[]` (oxirgi 20 sinov).
- **Qoralama saqlash:** `PUT /v1/admin/ai/configs/{feature}/draft {base_version, provider, model, fallback, prompt:{version, system:{uz,ru,en}}, params, pricing:{version, input_per_1k, output_per_1k, per_image, per_audio_minute}}`. Tahrirlash: SUPER_ADMIN, AI_MANAGER, AI_ENGINEER.
  - `base_version`: siz tahrirlagan versiya (qoralama bo'lsa uniki, bo'lmasa nashrdagisi).
  - Xatolar: `TRANSLATION_MISSING` (`details.lang`), `VERSION_CONFLICT` (`details.current_version`), `VALIDATION_ERROR` (`details.field`).
  - Hozircha faqat `mock` provayderi bor (D02 dan keyin haqiqiysi qo'shiladi).
- **Sinov (eval):** `POST .../versions/{v}/evaluations` → `passed`, `results.{uz,ru,en}.{cases,passed,rate}`, `failures[]`, `threshold`. Har bir til uchun natijani alohida ko'rsating.
- **Nashr:** `POST .../versions/{v}/publish`. Faqat SUPER_ADMIN va AI_MANAGER.
  - Oxirgi sinovi o'tmagan versiya: 409 `EVALUATION_REQUIRED`.
  - Ilgari nashr qilingan versiyaga qaytish (rollback) sinovsiz ishlaydi.
- **Xarajatlar:** `GET /v1/admin/ai/usage?group_by=day|month|feature|model|account|session|config&from=YYYY-MM-DD&to=YYYY-MM-DD&feature=`.
  - Javob: `total_cost_usd_micros`, `total_calls`, `items[]` (`key`, `calls`, `cost_usd_micros`, `fallback_calls`, `degraded_calls`, `clarify_calls`, tokenlar, `images`, `p95_latency_ms`).
  - Ko'rish huquqi qo'shimcha FINANCE_MANAGER va ANALYST ga ham bor.
  - USD = `cost_usd_micros / 1_000_000`. Kunlar Asia/Tashkent bo'yicha.

## Ishga tushirish
`./infra/dev/gen-env.sh .env && docker compose up --build`. Yangi xizmatlar: `ai-migrate` va `ai`. Kitchen `AI_URL` orqali ulanadi. Eski `.env` bo'lsa, `AI_OWNER_PASSWORD` va `AI_APP_PASSWORD` ni qo'shing yoki `.env` ni qayta yarating (postgres volume ham qayta yaratiladi).
