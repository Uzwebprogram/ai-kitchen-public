#!/bin/bash
# Local development only: one PostgreSQL with a database per service.
# Each service: <name>_owner runs migrations, <name>_app has DML only (SR-ENV-02).
set -euo pipefail
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" \
  -v owner_pw="$ACCOUNTS_OWNER_PASSWORD" -v app_pw="$ACCOUNTS_APP_PASSWORD" -v kc_pw="$KEYCLOAK_DB_PASSWORD" \
  -v kitchen_owner_pw="$KITCHEN_OWNER_PASSWORD" -v kitchen_app_pw="$KITCHEN_APP_PASSWORD" \
  -v commerce_owner_pw="$COMMERCE_OWNER_PASSWORD" -v commerce_app_pw="$COMMERCE_APP_PASSWORD" \
  -v operations_owner_pw="$OPERATIONS_OWNER_PASSWORD" -v operations_app_pw="$OPERATIONS_APP_PASSWORD" \
  -v ai_owner_pw="$AI_OWNER_PASSWORD" -v ai_app_pw="$AI_APP_PASSWORD" <<'SQL'
CREATE ROLE accounts_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE accounts_app LOGIN PASSWORD :'app_pw';
CREATE DATABASE accounts OWNER accounts_owner;
REVOKE ALL ON DATABASE accounts FROM PUBLIC;
GRANT CONNECT ON DATABASE accounts TO accounts_app;
CREATE ROLE kitchen_owner LOGIN PASSWORD :'kitchen_owner_pw';
CREATE ROLE kitchen_app LOGIN PASSWORD :'kitchen_app_pw';
CREATE DATABASE kitchen OWNER kitchen_owner;
REVOKE ALL ON DATABASE kitchen FROM PUBLIC;
GRANT CONNECT ON DATABASE kitchen TO kitchen_app;
CREATE ROLE commerce_owner LOGIN PASSWORD :'commerce_owner_pw';
CREATE ROLE commerce_app LOGIN PASSWORD :'commerce_app_pw';
CREATE DATABASE commerce OWNER commerce_owner;
REVOKE ALL ON DATABASE commerce FROM PUBLIC;
GRANT CONNECT ON DATABASE commerce TO commerce_app;
CREATE ROLE operations_owner LOGIN PASSWORD :'operations_owner_pw';
CREATE ROLE operations_app LOGIN PASSWORD :'operations_app_pw';
CREATE DATABASE operations OWNER operations_owner;
REVOKE ALL ON DATABASE operations FROM PUBLIC;
GRANT CONNECT ON DATABASE operations TO operations_app;
CREATE ROLE ai_owner LOGIN PASSWORD :'ai_owner_pw';
CREATE ROLE ai_app LOGIN PASSWORD :'ai_app_pw';
CREATE DATABASE ai OWNER ai_owner;
REVOKE ALL ON DATABASE ai FROM PUBLIC;
GRANT CONNECT ON DATABASE ai TO ai_app;
CREATE ROLE keycloak LOGIN PASSWORD :'kc_pw';
CREATE DATABASE keycloak OWNER keycloak;
SQL
