# Jonli pishirish (Live Gateway): mobil ulash uchun kontrakt

Branch: `claude/project-thread-0r91qa` (PR #4). Kontrakt: `contracts/openapi/live.json` (bilet va WebSocket protokoli `info.description` da). Sessiyalar: [cooking-sessions-handoff.md](cooking-sessions.md).

## Ulanish
1. Sessiyani oching: `POST /v1/me/cooking-sessions`.
2. Bilet oling: `POST /v1/live/tickets {session_id}` (gateway `:8000`, customer token). Javob: `ticket`, `expires_in` (60 s), `ws_url`.
3. `ws_url?ticket=...&lang=uz` ga ulaning (`ws://localhost:8100`). Bilet bir marta ishlaydi. Qayta ulanishda yangi bilet oling.
4. Birinchi xabar `snapshot` bo'ladi, unda sessiyaning tasdiqlangan holati keladi.

## Yuboriladigan xabarlar
- **Ovoz yoki matn:** `{"type":"utterance","request_id":"...","text":"..."}`. Nutqni matnga qurilmada aylantiring (STT). Mikrofon ishlamasa, xuddi shu xabarni klaviaturadan yuboring.
- **Kamera kadri:** `{"type":"frame","request_id":"...","image_base64":"..."}`. Ko'pi bilan sekundiga 1 ta, bir vaqtda bittadan. Ortiqchasi `dropped` bo'ladi.
- **Bo'lish (perebivanie):** foydalanuvchi gapira boshlasa, `{"type":"interrupt"}` yuboring va ovozli javobni darhol to'xtating. Kechikkan javob kelmaydi va qadamni o'zgartirmaydi.
- **Tugmalar:** `{"type":"action","action_id":"uuid","base_version":N,"action":{"type":"advance"}}`. Bu REST dagi `/actions` bilan bir xil ishlaydi.

## Keladigan xabarlar
- `suggestion`: `suggestion.text` ni ovoz chiqarib o'qing.
  - `applied: true`: "keyingi" degan buyruq qadamni o'tkazdi, yangi holat `session` da.
  - `requires_confirmation: true`: kamera qadam tugaganini ko'rdi. "Tasdiqlash" tugmasini ko'rsating, u `advance` action yuboradi.
  - `status: clarify` (`unsafe_advice`, `low_confidence` va boshqalar): xavfsiz matn keladi, qadam o'zgarmaydi.
- `snapshot`: boshqa qurilma holatni o'zgartirdi, ekranni qayta chizing.
- `conflict`: tugma eski holatda bosilgan, `session` dan qayta chizing.
- `degraded` (`quota_exceeded`, `ai_unavailable`, `ai_timeout`): `message` ni ko'rsating va retsept bo'yicha qo'lda davom eting.
- `cancelled`, `dropped`, `error`, `pong`.
