# Kitchen + gateway: frontend/mobile ulash uchun kontrakt

Branch: `claude/project-thread-0r91qa` (PR #4, commit 0eeace7). Frontend branchiga merge qiling.

## Asosiy
- Base URL: `http://localhost:8000` (gateway). Barcha chaqiruvlar, `/v1/auth/*` ham, shu orqali.
- CORS: `http://localhost:5173`.
- Kontraktlar: `contracts/openapi/kitchen.json`, `contracts/openapi/accounts.json`.
- `Accept-Language: uz|ru|en`; matnlar tarjima qilingan holda qaytadi (fallback uz).
- Xato formati: `{"error":{code,message,details,request_id,retryable}}`.

## Endpointlar
- `GET /v1/catalog/categories`, `GET /v1/catalog/products` (ochiq, Bearer ixtiyoriy)
- `GET /v1/recipes?category&cuisine=uz|int&max_minutes&level=easy|medium|hard&exclude_allergens&q&limit&cursor` → `{items, next_cursor}`; mijoz tokeni bilan har item'da `is_favorite`
- `GET /v1/recipes/{id|slug}` → ingredientlar va qadamlar bilan
- `POST /v1/recipes/match {product_slugs:[...]}` → yetishmaydigan ingredientlar soni bo'yicha (pantry staple hisobga olinmaydi)
- `GET /v1/me/favorites`, `PUT|DELETE /v1/me/favorites/{recipe_id}` (mijoz tokeni, `/v1/auth/otp/verify` dan)
- Admin (staff realm tokeni, PKCE client `core-admin`): `GET /v1/admin/recipes`, `GET /v1/admin/recipes/{id}`, `PATCH /v1/admin/recipes/{id} {published}` (faqat SUPER_ADMIN/ADMIN)

Rasm/ikon kalitlari retsept va mahsulot slug'lari: plov, lagman, somsa, manti, shurpa, bowl, avocado-salad, pesto-pasta (prototip kalitlari bilan bir xil).

## Lokal ishga tushirish
1. `infra/dev/gen-env.sh` bilan .env ga yangi kalitlar: INTERNAL_TOKEN, KITCHEN_OWNER_PASSWORD, KITCHEN_APP_PASSWORD.
2. `docker compose up`: kitchen DB/rollar, kitchen-migrate (seed bilan), redis, gateway qo'shiladi.
