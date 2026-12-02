# Ertalab: MacBook'da lokal AI Core + jonli kamera (15–20 daqiqa)

Maqsad: telefon kamerasi Go Live Gateway orqali bizning modelimizga (Ollama, `gemma3:12b`) ulanadi, pullik kalitsiz.

## 1. Ollama (bir marta)

```bash
brew install ollama
OLLAMA_KEEP_ALIVE=24h OLLAMA_CONTEXT_LENGTH=8192 ollama serve      # alohida terminalda qoldiring
ollama pull gemma3:12b          # ~8 GB. Mac'da 8 GB RAM bo'lsa: gemma3:4b (pastga qarang)
ollama run gemma3:12b "salom"   # modelni isitish, birinchi javob tez bo'lsin
```

Ollama'ni Docker ichida emas, Mac'ning o'zida ishlating: faqat shunda Apple GPU ishlaydi.

## 2. Backend'ni telefon ko'radigan qilib ishga tushirish

```bash
cd ai-kitchen
git pull                                   # claude/project-thread-0r91qa
[ -f .env ] || ./infra/dev/gen-env.sh .env
IP=$(ipconfig getifaddr en0)               # Mac'ning Wi-Fi manzili, masalan 192.168.1.10
PUBLIC_BIND=0.0.0.0 LIVE_PUBLIC_URL=ws://$IP:8100 docker compose up -d --build
```

- `PUBLIC_BIND=0.0.0.0` gateway (8000) va live (8100) portlarini Wi-Fi tarmog'iga ochadi. Usiz faqat Mac'ning o'zi ko'radi.
- AI Core Ollama'ga `host.docker.internal:11434` orqali o'zi ulanadi, sozlash shart emas.
- macOS "kiruvchi ulanishga ruxsat berilsinmi?" deb so'rasa, ruxsat bering. Telefon va Mac bir Wi-Fi'da bo'lsin.

## 3. Tekshiruv (1 daqiqa)

```bash
node infra/dev/smoke-live.mjs ~/Desktop/mahsulotlar.jpg     # rasm ixtiyoriy
API_URL=http://$IP:8000 node infra/dev/smoke-live.mjs         # telefon ko'radigan manzil orqali
```

Kutilgan natija: har qatorda `✔` va `answered by local/gemma3:12b`.

| Ko'rsangiz | Ma'nosi | Nima qilish |
|---|---|---|
| `⚠ FALLBACK` | Model o'z vaqtida javob bermadi (skan 15 s, qadam 10 s), zaxira javob berdi | `ollama serve` ishlayaptimi, model isitildimi tekshiring |
| `⚠ ... still mock` | Bazada mock konfiguratsiya e'lon qilingan | Admin → AI: `local` + `gemma3:12b` qoralama → baholash → e'lon |
| `✖ stopped fetch failed` | Backend ishlamayapti yoki IP noto'g'ri | `docker compose ps`, IP'ni qayta oling |

Bulutda shu zanjir Ollama bilan bir xil API beradigan soxta model bilan to'liq o'tdi: kirish → skan → sessiya → ovozli "keyingi" → kamera kadri, hammasi `local` orqali. Haqiqiy model sifatini faqat Mac'da ko'ramiz, chunki bulutdan model yuklab bo'lmaydi.

## 4. Mobil ilova

Ilovadagi API manzilini `http://$IP:8000` qiling (Expo'da odatda `EXPO_PUBLIC_API_URL`). Jonli ulanish manzilini (`ws://$IP:8100/...`) ilova o'zi ticket javobidan oladi. Kamera kadri: JPEG, uzun tomoni ~768 px, sekundiga ko'pi bilan 1 ta. Kamera hech qachon qadamni o'zi o'tkazmaydi: `requires_confirmation: true` kelsa, foydalanuvchi tasdiqlaydi.

## 8 GB RAM'li Mac

`ollama pull gemma3:4b`, keyin Admin → AI'da `cooking.step` va `scan.products` uchun model nomini `gemma3:4b` qilib e'lon qiling. Sifat pastroq, lekin tezroq.

Batafsil: [local-llm.md](local-llm.md), API: [profile-inbox.md](profile-inbox.md).
