#!/bin/sh
# Creates a local Core Admin staff user in the Keycloak "staff" realm and appends its
# password to .env (gitignored) as STAFF_<USERNAME>_PASSWORD. Keycloak asks to set up TOTP on the first login.
# Usage: ./infra/dev/create-staff-user.sh [username] [ROLE]   (defaults: admin.dev SUPER_ADMIN)
# Local development only.
set -eu
user="${1:-admin.dev}"
role="${2:-SUPER_ADMIN}"
env_file="${ENV_FILE:-.env}"
kc="${KEYCLOAK_URL:-http://127.0.0.1:8080}"
[ -f "$env_file" ] || { echo "$env_file not found; run ./infra/dev/gen-env.sh first" >&2; exit 1; }
admin_pw=$(sed -n 's/^KEYCLOAK_ADMIN_PASSWORD=//p' "$env_file")
password="Dev-$(openssl rand -hex 12)"

token=$(curl -sf "$kc/realms/master/protocol/openid-connect/token" \
  -d grant_type=password -d client_id=admin-cli -d username=admin --data-urlencode "password=$admin_pw" |
  sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
[ -n "$token" ] || { echo "cannot get a Keycloak admin token" >&2; exit 1; }
auth="Authorization: Bearer $token"

body=$(printf '{"username":"%s","enabled":true,"firstName":"%s","lastName":"(dev)","email":"%s@aikitchen.local","emailVerified":true,"requiredActions":["CONFIGURE_TOTP"],"credentials":[{"type":"password","value":"%s","temporary":false}]}' "$user" "$user" "$user" "$password")
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$kc/admin/realms/staff/users" -H "$auth" -H 'Content-Type: application/json' -d "$body")
[ "$code" = 201 ] || { echo "user create failed: HTTP $code (exists already?)" >&2; exit 1; }

id=$(curl -sf "$kc/admin/realms/staff/users?exact=true&username=$user" -H "$auth" | sed -n 's/^\[{"id":"\([^"]*\)".*/\1/p')
role_json=$(curl -sf "$kc/admin/realms/staff/roles/$role" -H "$auth")
curl -sf -X POST "$kc/admin/realms/staff/users/$id/role-mappings/realm" -H "$auth" -H 'Content-Type: application/json' -d "[$role_json]"

key=$(printf '%s' "$user" | tr 'a-z' 'A-Z' | tr -c 'A-Z0-9\n' '_')
printf 'STAFF_%s_PASSWORD=%s\n' "$key" "$password" >> "$env_file"
echo "created staff user $user with role $role; credentials appended to $env_file"
