# Profile, preferences, admin users and the notification inbox

The screens that still ran on local or prototype data now have APIs. All of them go through the API gateway (`http://localhost:8000` locally) with the usual tokens. Contracts: `contracts/openapi/accounts.json` and `contracts/openapi/operations.json`. Errors use the usual envelope, with `message` in the `Accept-Language` language (uz, ru, en).

## Mobile: profile and preferences (Accounts)

- `GET /v1/me/profile` (customer token) returns `{account_id, phone, name, experience, goals[], diet[], allergies[], version, created_at, updated_at}`.
- `PATCH /v1/me/profile` takes any subset of `name` (1–60 characters, `null` clears it), `experience`, `goals`, `diet` and `allergies`. Send `base_version` to avoid overwriting a change made on another device; a stale one gives 409 `VERSION_CONFLICT` with `details.profile`. It returns the saved profile.
- Codes match what `state/prefs.tsx` keeps, without the prefix:

| Field | Codes |
|---|---|
| `experience` | `new`, `mid`, `pro` |
| `goals` | `quick`, `healthy`, `family`, `weight` |
| `diet` | `veg`, `meatless`, `lowsugar`, `mild` |
| `allergies` | `gluten`, `egg`, `nuts`, `milk`, `fish`, `soy`, `sesame` |

- `allergy.seafood` in the app maps to `fish`.
- Allergy codes are Kitchen's recipe allergen codes, so they go straight into `GET /v1/recipes?exclude_allergens=...` and the allergy warning sheet.
- Suggested flow: load the profile after sign-in, use it as the source of truth, and keep the local copy only as an offline cache.
- `ACCOUNT_BLOCKED` (403) can come from `PATCH /v1/me/profile`, `POST /v1/auth/otp/verify` and `POST /v1/auth/refresh`. Show the message and sign out.

## Mobile: notification inbox (Operations)

- `GET /v1/me/notifications?limit=20&cursor=&unread=true` returns `{items: [{id, kind, personal, title, body, created_at, read, read_at}], unread_count, next_cursor}`.
  - `title` and `body` are already in the request language.
  - `personal: true` means the message was sent to this person only, for example by support.
- `POST /v1/me/notifications/{id}/read` returns 204. It needs no body or Idempotency-Key and can be repeated.
- `POST /v1/me/notifications/read-all` returns `{marked}`.
- The bell badge is `unread_count`.

## Core Admin: users (Accounts)

- `GET /v1/admin/users?q=&status=active|blocked&limit=&cursor=`
  - Newest first. `total` is on the first page only.
  - Who can view: SUPER_ADMIN, ADMIN, PRODUCT_MANAGER, FINANCE_MANAGER, SUPPORT_MANAGER, VIEWER (`users.view`).
- Phones are masked (`+99890*****67`) unless the caller is SUPER_ADMIN or ADMIN (`users.pii`). Without that right, a phone search needs the full number.
- `GET /v1/admin/users/{account_id}` returns the account, its profile (preferences and allergies) and the last 20 staff actions.
- Subscription, bonus and tickets for the same person come from the existing `/v1/admin/commerce/accounts/{id}` and ticket endpoints.
- `POST /v1/admin/users/{id}/block` and `/unblock` take `{reason}` (3–500 characters). Only SUPER_ADMIN and ADMIN (`users.block`) can do this, and it is audited.
  - Blocking stops new sign-ins, token refresh and profile edits.
  - An access token that was already issued keeps working for up to 5 minutes.

## Core Admin: inbox messages (Operations)

`POST /v1/admin/notifications` has two new kinds:

| Message | Body | Who can send |
|---|---|---|
| To all customers | `audience: "all", purpose: "service", channel: "inbox"` | SUPER_ADMIN, ADMIN, MARKETING_MANAGER |
| To one customer | `audience: "account", account_id, purpose: "service", channel: "inbox"` | Those three plus SUPPORT_MANAGER |

- Waitlist campaigns are unchanged. The default audience is `waitlist`.
- The detail view now shows `audience`, `account_id` and `read` (how many people have read it).

## Not covered yet

- Real push delivery to phones. Only a log adapter exists until the push provider is chosen.
- Deleting an account (privacy requests).
- Blocking that cuts off an access token immediately. That needs a check in the gateway on every request.
