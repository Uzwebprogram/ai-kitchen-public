/** Reads JWT claims for display only. Signatures are verified by the API gateway, never by the app. */
export function decodeJwt(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1] ?? '';
    const b64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=');
    return JSON.parse(globalThis.atob(b64));
  } catch {
    return {};
  }
}
