import type { Config } from './config.ts';
import { Unavailable } from './errors.ts';
import { loginTicket, type TicketClaims } from './secrets.ts';

export type Tokens = {
  token_type: 'Bearer';
  access_token: string;
  expires_in_seconds: number;
  refresh_token: string;
  refresh_expires_in_seconds: number;
};

export class InvalidGrant extends Error {}

export class Keycloak {
  private readonly config: Config;
  constructor(config: Config) { this.config = config; }

  private endpoint(path: string): string {
    return `${this.config.keycloak.url}/realms/${encodeURIComponent(this.config.keycloak.realm)}/protocol/openid-connect/${path}`;
  }

  private async post(path: string, form: Record<string, string>): Promise<Response> {
    const { clientId, clientSecret, timeoutMs } = this.config.keycloak;
    try {
      return await fetch(this.endpoint(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...form, client_id: clientId, client_secret: clientSecret }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new Unavailable('keycloak unreachable');
    }
  }

  private async tokens(response: Response): Promise<Tokens> {
    if (response.status === 400 || response.status === 401) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (body.error === 'invalid_grant') throw new InvalidGrant();
      throw new Unavailable(`keycloak rejected the client: ${response.status} ${body.error ?? ''}`);
    }
    if (!response.ok) throw new Unavailable(`keycloak status ${response.status}`);
    const body = await response.json() as Record<string, unknown>;
    if (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string') throw new Unavailable('keycloak response');
    return {
      token_type: 'Bearer',
      access_token: body.access_token,
      expires_in_seconds: Number(body.expires_in),
      refresh_token: body.refresh_token,
      refresh_expires_in_seconds: Number(body.refresh_expires_in),
    };
  }

  /** Signs a one-time login ticket and exchanges it for a Keycloak session in the customers realm. */
  async login(claims: TicketClaims): Promise<Tokens> {
    const { key, issuer, lifetime } = this.config.ticket;
    const ticket = loginTicket(key, issuer, this.config.keycloak.realm, lifetime, claims);
    try {
      return await this.tokens(await this.post('token', { grant_type: 'password', login_ticket: ticket }));
    } catch (err) {
      // A fresh ticket that Keycloak refuses means misconfiguration (key, clock), not a client error.
      if (err instanceof InvalidGrant) throw new Unavailable('keycloak refused a fresh login ticket');
      throw err;
    }
  }

  async refresh(refreshToken: string): Promise<Tokens> {
    return this.tokens(await this.post('token', { grant_type: 'refresh_token', refresh_token: refreshToken }));
  }

  /** Ends the Keycloak session behind the refresh token. Unknown or expired tokens are not an error. */
  async logout(refreshToken: string): Promise<void> {
    const response = await this.post('logout', { refresh_token: refreshToken });
    if (response.ok || response.status === 400) return;
    throw new Unavailable(`keycloak logout status ${response.status}`);
  }
}
