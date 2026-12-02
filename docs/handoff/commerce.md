# Commerce: frontend/mobile ulash uchun kontrakt

Branch: `claude/project-thread-0r91qa` (PR #4, commit 8374497). Frontend branchiga merge qiling.
Kontrakt: `contracts/openapi/commerce.json`. Base URL: `http://localhost:8000` (gateway). `Accept-Language: uz|ru|en`.
Narxlar (49 000 / 399 000 so'm, yillikda 7 kun bepul) prototipdan olingan namuna, D03 da tasdiqlanadi.

## Mobil ekranlar
- **Premium ekrani:** `GET /v1/plans` (ochiq) → `items[]` (code, name, period, price_uzs, trial_days) va `entitlements.free|premium` (Free/Premium jadvali uchun; `limit: null` = cheksiz).
- **Profil va kartochka "Free · 3/5 AI sessiya":** `GET /v1/me/subscription` → `tier` (free|premium), `subscription` (status, will_renew, current_period_end, trial_end), `entitlements`. Sessiyalar sarfini hisoblash keyin AI Core bilan keladi.
- **"7 kun bepul sinab ko'rish":** `POST /v1/me/purchases {plan_code, provider}` + `Idempotency-Key` → `{id, status:"pending"}`.
  - Haqiqiy do'konda `app_account_token` ni Apple/Google xaridiga beriladi.
  - Demo uchun `provider:"test"`, keyin `POST /v1/me/purchases/{id}/test-confirm {result:"succeeded"|"failed"}`.
- **To'lov holati ekrani (kutilmoqda / faol / rad etildi):** `GET /v1/me/purchases/{id}` → `status`: pending | succeeded | failed.
- **"Xaridni tiklash":** `POST /v1/me/subscription/restore` → joriy holat.
- **Bonuslar ekrani:**
  - `GET /v1/me/bonus` → balance, referral_code, referral_applied.
  - `GET /v1/me/bonus/entries?limit&cursor` → tarix (title tarjima qilingan, amount ishorali, code ikonka uchun).
  - `POST /v1/me/bonus/referral {code}` va `POST /v1/me/bonus/redemptions {amount, purpose:"premium_discount"|"ai_credits"}`, ikkalasi `Idempotency-Key` bilan.

## Core Admin
- `GET /v1/admin/commerce/accounts/{account_id}` → obuna, bonus va tarix, xaridlar, provayder hodisalari. Rollar: SUPER_ADMIN, ADMIN, FINANCE_MANAGER, SUPPORT_MANAGER.
- `POST .../bonus-adjustments {amount, reason}` va `POST .../bonus-entries/{entry_id}/reversal {reason}`. Rollar: SUPER_ADMIN, FINANCE_MANAGER. Ikkalasi `Idempotency-Key` bilan va auditga yoziladi.

## Xatolar
409 kodlari ekranda ko'rsatiladi: ALREADY_SUBSCRIBED, INSUFFICIENT_BALANCE, REFERRAL_INVALID, REFERRAL_ALREADY_SET. Xabar `error.message` da tayyor tarjima bilan keladi.

## Lokal ishga tushirish
`.env` ga uchta kalit qo'shing (yoki `infra/dev/gen-env.sh` ni qayta ishga tushiring): COMMERCE_OWNER_PASSWORD, COMMERCE_APP_PASSWORD, COMMERCE_WEBHOOK_SECRET_TEST.
Postgres hajmi oldin yaratilgan bo'lsa, commerce bazasi init skriptida avtomatik yaratilmaydi. Bunday holda `docker compose down -v` qiling, yoki commerce_owner/commerce_app rollari va commerce bazasini qo'lda yarating.
Keyin `docker compose up --build`.
