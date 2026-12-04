/**
 * Token helpers for the Edge Functions (§5.1). WebCrypto only, so the same code runs in Deno,
 * browsers and Node 20+.
 */

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export interface SessionClaims { sub: string; exp: number }

/** Issues the session token the other functions require (HMAC-SHA256, server secret). */
export async function signSession(secret: string, accountId: string, nowMs: number, ttlSeconds = 12 * 3600): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ sub: accountId, exp: Math.floor(nowMs / 1000) + ttlSeconds } satisfies SessionClaims)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

/** Returns the account id, or null if the token is forged, malformed or expired. */
export async function verifySession(secret: string, token: string | null | undefined, nowMs: number): Promise<string | null> {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(body))) as SessionClaims;
    if (typeof claims.sub !== 'string' || claims.exp * 1000 < nowMs) return null;
    return claims.sub;
  } catch { return null; }
}

export interface CrazyGamesClaims { userId: string; username: string; exp: number }

/**
 * Verifies a CrazyGames SDK user token (RS256 JWT). `publicKeyPem` is CrazyGames' published key;
 * the Edge Function fetches and caches it. Returns the claims, or null when invalid or expired.
 */
export async function verifyCrazyGamesToken(token: string, publicKeyPem: string, nowMs: number): Promise<CrazyGamesClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  try {
    const header = JSON.parse(new TextDecoder().decode(fromB64url(h))) as { alg?: string };
    if (header.alg !== 'RS256') return null;
    const der = fromB64url(publicKeyPem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_'));
    const key = await crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(s), enc.encode(`${h}.${p}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(p))) as Partial<CrazyGamesClaims>;
    if (typeof claims.userId !== 'string' || typeof claims.exp !== 'number' || claims.exp * 1000 < nowMs) return null;
    return { userId: claims.userId, username: claims.username ?? '', exp: claims.exp };
  } catch { return null; }
}

export const _test = { b64url, fromB64url };
