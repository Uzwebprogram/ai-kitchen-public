#!/bin/sh
# Runs the backend on the host without Docker for the services themselves:
# Accounts (:3100), Kitchen (:3200), Commerce (:3300), Operations (:3400), AI Core (:3500, Python), the Live Gateway (:8100, Go, in Docker) and the gateway (:8000, all interfaces,
# so a phone on the same Wi-Fi can reach it). Uses the local PostgreSQL (databases accounts,
# kitchen, commerce, operations, ai created beforehand), Keycloak on :8080 and Redis on :6379.
# Applies migrations, the demo catalog and the app content first. Logs: .local/logs/*.log. Stop: ./infra/dev/run-local.sh stop
# Timeouts are long because the local model (Ollama on a laptop CPU) can take 15-40 s per answer.
# Local development only.
set -eu
cd "$(dirname "$0")/../.."
logs=.local/logs
mkdir -p "$logs"

stop() { for s in accounts kitchen commerce operations gateway; do pkill -f "ai-kitchen-$s" 2>/dev/null || true; done; pkill -f 'uvicorn app.main:app --port 3500' 2>/dev/null || true; docker rm -f ai-kitchen-live >/dev/null 2>&1 || true; }
if [ "${1:-}" = stop ]; then stop; echo stopped; exit 0; fi

set -a; . ./.env; set +a
export PGHOST="${PGHOST_LOCAL:-localhost}"

for s in accounts kitchen commerce operations gateway; do
  [ -d "backend/api/$s/node_modules" ] || (cd "backend/api/$s" && npm ci --silent)
done
ai=backend/ai/ai-core
[ -x "$ai/.venv/bin/uvicorn" ] || (cd "$ai" && python3.13 -m venv .venv && .venv/bin/pip install -q -r requirements.txt)

# Migrations under each schema owner; the services then run as the DML-only *_app role.
(cd backend/api/accounts && PGDATABASE=accounts PGUSER=accounts_owner PGPASSWORD="$ACCOUNTS_OWNER_PASSWORD" ACCOUNTS_APP_ROLE=accounts_app node src/migrate.ts)
(cd backend/api/kitchen && PGDATABASE=kitchen PGUSER=kitchen_owner PGPASSWORD="$KITCHEN_OWNER_PASSWORD" KITCHEN_APP_ROLE=kitchen_app sh -c 'node src/migrate.ts && node src/seed.ts')
(cd backend/api/commerce && PGDATABASE=commerce PGUSER=commerce_owner PGPASSWORD="$COMMERCE_OWNER_PASSWORD" COMMERCE_APP_ROLE=commerce_app node src/migrate.ts)
(cd backend/api/operations && PGDATABASE=operations PGUSER=operations_owner PGPASSWORD="$OPERATIONS_OWNER_PASSWORD" OPERATIONS_APP_ROLE=operations_app sh -c 'node src/migrate.ts && node src/seed.ts')
(cd "$ai" && PGDATABASE=ai PGUSER=ai_owner PGPASSWORD="$AI_OWNER_PASSWORD" AI_APP_ROLE=ai_app sh -c '.venv/bin/python -m app.migrate && .venv/bin/python -m app.seed')

stop
start() { # name dir env...
  name=$1; dir=$2; shift 2
  (cd "backend/api/$dir" && env "$@" nohup node --title="ai-kitchen-$name" src/server.ts >"../../../$logs/$name.log" 2>&1 </dev/null &)
}
start accounts accounts PGDATABASE=accounts PGUSER=accounts_app PGPASSWORD="$ACCOUNTS_APP_PASSWORD" INTERNAL_TOKEN="$INTERNAL_TOKEN" \
  ACCOUNTS_SECRET="$ACCOUNTS_SECRET" TRUST_PROXY_HOPS=1 SMS_MODE=test TEST_SMS_CODE="$TEST_SMS_CODE" \
  KEYCLOAK_URL=http://localhost:8080 KEYCLOAK_CLIENT_SECRET="$ACCOUNTS_KEYCLOAK_CLIENT_SECRET" TICKET_PRIVATE_KEY="$TICKET_PRIVATE_KEY"
start kitchen kitchen PGDATABASE=kitchen PGUSER=kitchen_app PGPASSWORD="$KITCHEN_APP_PASSWORD" INTERNAL_TOKEN="$INTERNAL_TOKEN" AI_URL=http://localhost:3500 AI_TIMEOUT_MS=60000
(cd "$ai" && env PGDATABASE=ai PGUSER=ai_app PGPASSWORD="$AI_APP_PASSWORD" INTERNAL_TOKEN="$INTERNAL_TOKEN" COMMERCE_URL=http://localhost:3300 \
  nohup .venv/bin/uvicorn app.main:app --port 3500 >"../../../$logs/ai.log" 2>&1 </dev/null &)
start commerce commerce PGDATABASE=commerce PGUSER=commerce_app PGPASSWORD="$COMMERCE_APP_PASSWORD" INTERNAL_TOKEN="$INTERNAL_TOKEN" \
  COMMERCE_WEBHOOK_SECRET_TEST="$COMMERCE_WEBHOOK_SECRET_TEST" COMMERCE_TEST_STORE=on
start operations operations PORT=3400 PGDATABASE=operations PGUSER=operations_app PGPASSWORD="$OPERATIONS_APP_PASSWORD" \
  INTERNAL_TOKEN="$INTERNAL_TOKEN" NOTIFY_DISPATCH_INTERVAL_MS=5000
# Live Gateway: Go is not needed on the host; the image is built from backend/live/live-gateway.
# The app dials LIVE_PUBLIC_URL directly, so use the LAN address (phones on the same Wi-Fi).
lan=$(ipconfig getifaddr en0 2>/dev/null || echo localhost)
docker image inspect ai-kitchen-live:local >/dev/null 2>&1 || docker build -q -t ai-kitchen-live:local backend/live/live-gateway >/dev/null
docker run -d --name ai-kitchen-live -p 8100:8100 -e INTERNAL_TOKEN="$INTERNAL_TOKEN" \
  -e KITCHEN_URL=http://host.docker.internal:3200 -e AI_URL=http://host.docker.internal:3500 -e AI_TIMEOUT_SECONDS=45 \
  -e REDIS_URL=redis://host.docker.internal:6379 -e LIVE_PUBLIC_URL="ws://$lan:8100" ai-kitchen-live:local >/dev/null
start gateway gateway UPSTREAM_TIMEOUT_MS=70000 INTERNAL_TOKEN="$INTERNAL_TOKEN" ACCOUNTS_URL=http://localhost:3100 KITCHEN_URL=http://localhost:3200 \
  COMMERCE_URL=http://localhost:3300 OPERATIONS_URL=http://localhost:3400 AI_URL=http://localhost:3500 LIVE_URL=http://localhost:8100 KEYCLOAK_URL=http://localhost:8080 REDIS_URL=redis://localhost:6379 \
  CORS_ORIGINS="${CORS_ORIGINS:-http://localhost:5173}"
sleep 2
for p in 3100 3200 3300 3400 3500 8100 8000; do
  printf ':%s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "http://localhost:$p/healthz" || echo down
done
echo "logs in $logs"
