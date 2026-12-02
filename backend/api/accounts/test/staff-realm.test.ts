// Checks the staff realm as imported into Keycloak: no password grant, and a password
// login always continues to a second-factor step.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { KEYCLOAK_URL } from './helpers.ts';

const ADMIN_USER = process.env.KEYCLOAK_ADMIN_USER ?? 'admin';
const ADMIN_PASSWORD = process.env.KEYCLOAK_ADMIN_PASSWORD ?? 'admin';
const REDIRECT = process.env.STAFF_ADMIN_REDIRECT_URI?.replace('*', 'callback') ?? 'http://localhost:5173/callback';

async function adminToken(): Promise<string> {
  const r = await fetch(`${KEYCLOAK_URL}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: ADMIN_USER, password: ADMIN_PASSWORD }),
  });
  return (await r.json()).access_token;
}

test('staff realm: 5 min tokens, rotation, roles, no direct grant', async () => {
  const auth = { Authorization: `Bearer ${await adminToken()}` };
  const realm = await (await fetch(`${KEYCLOAK_URL}/admin/realms/staff`, { headers: auth })).json();
  assert.equal(realm.accessTokenLifespan, 300);
  assert.equal(realm.revokeRefreshToken, true);
  assert.equal(realm.refreshTokenMaxReuse, 0);
  assert.equal(realm.bruteForceProtected, true);
  const roles = (await (await fetch(`${KEYCLOAK_URL}/admin/realms/staff/roles`, { headers: auth })).json()).map((r: any) => r.name);
  for (const role of ['SUPER_ADMIN', 'ADMIN', 'SUPPORT_MANAGER', 'VIEWER']) assert.ok(roles.includes(role), role);

  const grant = await fetch(`${KEYCLOAK_URL}/realms/staff/protocol/openid-connect/token`, {
    method: 'POST', body: new URLSearchParams({ grant_type: 'password', client_id: 'core-admin', username: 'x', password: 'y' }),
  });
  assert.ok([400, 401].includes(grant.status));
  assert.equal((await grant.json()).error, 'unauthorized_client');
});

test('staff realm: correct password is not enough, a second factor is required', async () => {
  const auth = { Authorization: `Bearer ${await adminToken()}`, 'Content-Type': 'application/json' };
  const username = 'staff-' + randomUUID().slice(0, 8);
  const password = 'Test-' + randomUUID();
  const created = await fetch(`${KEYCLOAK_URL}/admin/realms/staff/users`, {
    method: 'POST', headers: auth,
    body: JSON.stringify({ username, email: `${username}@example.test`, firstName: 'Test', lastName: 'Staff', emailVerified: true, enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }] }),
  });
  assert.equal(created.status, 201);

  const verifier = randomBytes(32).toString('base64url');
  const authorize = new URL(`${KEYCLOAK_URL}/realms/staff/protocol/openid-connect/auth`);
  authorize.search = new URLSearchParams({
    client_id: 'core-admin', response_type: 'code', scope: 'openid', redirect_uri: REDIRECT, state: randomUUID(),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  }).toString();
  const page = await fetch(authorize, { redirect: 'manual' });
  assert.equal(page.status, 200);
  const cookies = page.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const action = (await page.text()).match(/action="([^"]+)"/)![1].replaceAll('&amp;', '&');
  const login = await fetch(action, {
    method: 'POST', redirect: 'manual',
    headers: { Cookie: cookies, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password, credentialId: '' }),
  });
  // Keycloak either renders the TOTP setup page or redirects to the CONFIGURE_TOTP required action.
  const location = login.headers.get('location') ?? '';
  assert.ok(!location.includes('code='), 'no authorization code after the password alone');
  let page2 = login;
  if (login.status === 302) {
    assert.match(location, /\/login-actions\/required-action/);
    const more = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    page2 = await fetch(location, { redirect: 'manual', headers: { Cookie: [cookies, more].filter(Boolean).join('; ') } });
  }
  assert.equal(page2.status, 200);
  assert.match(await page2.text(), /totp|authenticator/i, 'second-factor setup page');
});
