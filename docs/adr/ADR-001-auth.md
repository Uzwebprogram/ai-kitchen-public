# ADR-001: Autentifikatsiya — Keycloak + Node.js'dagi Accounts

Holat: taklif (mahsulot egasi tasdig'ini kutmoqda) · 2026-11-23 · To'liq hujjat: https://claude.ai/artifact/J8C3CbJSn6M11HoQV4XPeY

## Qaror

- Tokenlarni **Keycloak** chiqaradi, ikki realm: `customers` (mijozlar) va `staff` (xodimlar, TOTP majburiy). JWT RS256, access 5 daqiqa, refresh rotatsiyasi (API-AUTH-01, ADM-GEN-01).
- Kirish mantiqi (SMS OTP, keyin Telegram, Google, Apple, bog'lash) **Accounts** servisida, Node.js/TypeScript'da qoladi (`backend/api/accounts`).
- API formatlari shablondan: snake_case, UUID v7, `{"error":{code,message,details,request_id,retryable}}`, Idempotency-Key 24 soat / 422.

## Ochiq savol yopildi: OTP'dan keyin Keycloak token qanday olinadi

Tanlov: **(a) bir martalik login ticket + Keycloak'dagi kichik Java authenticator**.

Accounts kodni tekshiradi, keyin 30 soniyalik ES256 ticket imzolaydi (`sub` = `account_id`, `jti`, `device_id`, `amr`). Ticket `accounts` klientining direct grant'iga `login_ticket` parametri sifatida yuboriladi. `accounts-login-ticket` authenticator imzo, issuer, audience (= realm), muddat va `jti` bir martaligini tekshiradi, foydalanuvchini `id = account_id` bilan topadi yoki yaratadi. Natijada Keycloak oddiy realm tokenlarini chiqaradi.

Prototip Keycloak 26.4.2 da tekshirildi (integratsion testlar, haqiqiy Postgres + Keycloak, prod rejimi):
- `sub` = `account_id`, `exp - iat` = 300, `device_id` claim, `aud` ichida `ai-kitchen-api`;
- ticket qayta yuborilsa rad etiladi;
- refresh rotatsiya qiladi; eski refresh qayta ishlatilsa, butun sessiya yopiladi;
- Keycloak ishlamasa, 503 `retryable: true` va kod sarflanmaydi.

Rad etilgan variantlar:
- **(b) Token Exchange.** Standart V2 (Keycloak 26.2+) faqat shu realm tokenini almashtiradi; boshqa foydalanuvchi nomidan token olish (impersonation) faqat eski V1 da va `token-exchange` hamda `admin-fine-grained-authz:v1` preview funksiyalarini yoqishni talab qiladi. Mijozlar kirishining kritik yo'lini preview funksiyaga qurmaymiz. (Prototip qilinmadi, hujjatlar asosida.)
- **(c) Direct grant + bir martalik parol.** Har kirishda Admin API orqali parol o'rnatish kerak: ikki chaqiruv, parallel kirishlarda poyga, parol siyosati va brute-force hisoblagichlari bilan to'qnashuv, OAuth 2.1 da password grant eskirgan.

Narxi: stekka ~150 qator Java qo'shiladi (`infra/keycloak/login-ticket`, unit testlar bilan). Keycloak `Authenticator` SPI rasman "internal" deb belgilangan, shuning uchun Keycloak versiyasi yangilanganda shu modul testdan o'tkaziladi (CI'da bor).

## Keyin

- Telegram, Google, Apple: Accounts tekshiradi, o'sha ticket bilan kiradi (`amr` = `telegram`, `google`, `apple`).
- API gateway: JWKS orqali tekshirish, idempotency va rate limit'ni Redis'ga ko'chirish, ichkarida gRPC.
- Refresh'ni qurilmaga qattiq bog'lash (DPoP) — hozir `device_id` faqat sessiya va token claim'ida.
- WebAuthn'ni xodimlar uchun TOTP'ga muqobil qilish.
