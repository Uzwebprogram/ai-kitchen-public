export const config = {
  keycloakUrl: import.meta.env.VITE_KEYCLOAK_URL ?? 'http://localhost:8080',
  realm: import.meta.env.VITE_KEYCLOAK_REALM ?? 'staff',
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? 'core-admin',
  apiUrl: (import.meta.env.VITE_API_URL ?? 'http://localhost:8000') as string,
  env: (import.meta.env.VITE_APP_ENV ?? 'LOCAL') as string,
};
