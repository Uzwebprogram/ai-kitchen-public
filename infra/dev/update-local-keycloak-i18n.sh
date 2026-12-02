#!/bin/sh
# Brings an already-imported local Keycloak up to date with the staff login languages:
# copies the aikitchen login theme into the container, restarts it, and enables
# uz/ru/en on the staff realm (realm import skips existing realms, so this is needed once).
# New stacks get all of this from the image and staff-realm.json. Local development only.
set -eu
container="${KEYCLOAK_CONTAINER:-ai-kitchen-keycloak-local}"
kc="${KEYCLOAK_URL:-http://127.0.0.1:8080}"
env_file="${ENV_FILE:-.env}"
admin_pw=$(sed -n 's/^KEYCLOAK_ADMIN_PASSWORD=//p' "$env_file")

docker cp infra/keycloak/themes/aikitchen "$container":/opt/keycloak/themes/
docker restart "$container" >/dev/null
printf 'waiting for Keycloak'
until curl -sf "$kc/realms/staff" >/dev/null; do printf .; sleep 2; done; echo

token=$(curl -sf "$kc/realms/master/protocol/openid-connect/token" \
  -d grant_type=password -d client_id=admin-cli -d username=admin --data-urlencode "password=$admin_pw" |
  sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
curl -sf -X PUT "$kc/admin/realms/staff" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"internationalizationEnabled":true,"supportedLocales":["uz","ru","en"],"defaultLocale":"uz","loginTheme":"aikitchen"}'
echo "staff realm: languages uz, ru, en; login theme aikitchen"
