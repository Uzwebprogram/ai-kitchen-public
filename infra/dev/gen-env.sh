#!/bin/sh
# Writes a .env with fresh random secrets for the local Docker Compose stack.
# Never reuse these values outside a developer machine or CI.
set -eu
target="${1:-.env}"
if [ -e "$target" ]; then echo "$target already exists; remove it to regenerate" >&2; exit 1; fi
rand() { openssl rand -hex 24; }
b64() { base64 | tr -d '\n'; }
key_der=$(mktemp)
trap 'rm -f "$key_der"' EXIT
openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -outform DER > "$key_der"
cat > "$target" <<ENV
POSTGRES_PASSWORD=$(rand)
ACCOUNTS_OWNER_PASSWORD=$(rand)
ACCOUNTS_APP_PASSWORD=$(rand)
KEYCLOAK_DB_PASSWORD=$(rand)
KITCHEN_OWNER_PASSWORD=$(rand)
KITCHEN_APP_PASSWORD=$(rand)
INTERNAL_TOKEN=$(rand)
COMMERCE_OWNER_PASSWORD=$(rand)
COMMERCE_APP_PASSWORD=$(rand)
COMMERCE_WEBHOOK_SECRET_TEST=$(rand)
OPERATIONS_OWNER_PASSWORD=$(rand)
OPERATIONS_APP_PASSWORD=$(rand)
AI_OWNER_PASSWORD=$(rand)
AI_APP_PASSWORD=$(rand)
KEYCLOAK_ADMIN_PASSWORD=$(rand)
ACCOUNTS_KEYCLOAK_CLIENT_SECRET=$(rand)
ACCOUNTS_SECRET=$(rand)
TEST_SMS_CODE=012345
TICKET_PRIVATE_KEY=$(b64 < "$key_der")
TICKET_PUBLIC_KEY=$(openssl pkey -inform DER -in "$key_der" -pubout -outform DER | b64)
STAFF_ADMIN_REDIRECT_URI=http://localhost:5173/*
ENV
chmod 600 "$target"
echo "wrote $target"
