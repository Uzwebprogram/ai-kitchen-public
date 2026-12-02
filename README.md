# AI Kitchen

A voice- and camera-guided cooking assistant for Uzbekistan. It walks home cooks through a dish step by step in **Uzbek, Russian or English**, so more started dishes get finished.

Built by [One Key Technology](https://onekeytech.uz/), Tashkent.

**Product tour:** [screens of the app and admin](https://claude.ai/artifact/71VRhdRo59cLZos8oyqqQX)

<p>
  <img src="docs/screenshots/m-home-resume.jpg" width="180" alt="Home">
  <img src="docs/screenshots/recipe.jpg" width="180" alt="Recipe">
  <img src="docs/screenshots/m-cook-timer.jpg" width="180" alt="Cooking mode">
  <img src="docs/screenshots/m-live-chat.jpg" width="180" alt="Live assistant">
</p>

## What it does

- **Cooking mode** with step timers and hands-free voice ("next", "start timer"); sessions can be resumed mid-step on any device.
- **Live assistant**: ask questions during a step; answers are grounded in the verified recipe.
- **Fridge scan**: photograph ingredients, confirm the uncertain ones, get matching recipes.
- **Catalog** of verified local recipes (plov, shorva, manti, lagman) that scale by portion.
- **Premium and bonuses**: free tier with AI limits, subscriptions in UZS, referral points.
- **Core Admin**: recipes, versioned AI configurations with rollback, AI cost per call, support tickets, remote config and feature flags, device waitlist.

<p>
  <img src="docs/screenshots/admin-ai-configs.jpg" width="440" alt="AI configurations">
  <img src="docs/screenshots/admin-recipes.jpg" width="440" alt="Recipes admin">
</p>

## Architecture

```
frontend/
  mobile-app/   React Native (Expo), phone OTP sign-in
  core-admin/   React + Vite, staff sign-in via Keycloak (password + TOTP)
backend/
  api/          Node.js/TypeScript services: accounts, kitchen, commerce, operations, gateway
  ai/           Python (FastAPI) AI Core: model configs, evals, quotas, safety, usage
  live/         Go live gateway (WebSocket) for real-time cooking sessions
contracts/      OpenAPI contracts
infra/          Keycloak realms, PostgreSQL, local dev scripts
docs/           architecture, ADRs, service handoffs
```

- One public entry point: the API gateway (JWKS verification, Redis rate limits).
- Each service owns its own PostgreSQL database.
- **AI runs on our own open-weight model** (Gemma via Ollama, OpenAI-compatible), grounded with retrieval over our recipe database. Paid providers can be added per task later; a mock provider is the fallback.

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/adr](docs/adr).

## Run locally

```sh
./infra/dev/gen-env.sh          # generates a local .env with random secrets
docker compose up --build       # Postgres, Keycloak :8080, Redis, services, gateway :8000
```

- Mobile app: `cd frontend/mobile-app && npm install && npx expo start`
- Core Admin: `cd frontend/core-admin && npm install && npm run dev` (http://localhost:5173)
- Staff user for the admin: `./infra/dev/create-staff-user.sh`

## Status

Early development (started November 2026). Recipes and figures in the app are sample data.

---

## O'zbekcha

AI Kitchen — oshxonada ovoz va kamera orqali bosqichma-bosqich yordam beradigan ilova. O'zbek, rus va ingliz tillarida ishlaydi. Tarkibi: mobil ilova (iOS/Android), Core Admin paneli, backend xizmatlari va retseptlar bazasiga tayangan o'z mahalliy AI modelimiz.
