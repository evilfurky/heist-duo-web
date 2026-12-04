import { signSession, verifySession } from './auth';
import { ServerError, type GameServer } from './GameServer';

export interface ApiDeps {
  server: GameServer;
  sessionSecret: string;
  /** Verifies a platform (CrazyGames) token and returns its user id, or null if invalid. */
  verifyPlatformToken(token: string): Promise<string | null>;
  now(): number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Request routing for the `api` Edge Function, kept here so it is unit-tested with the rest of
 * the rules. Returns an HTTP status and a JSON body.
 */
export async function handleApi(deps: ApiDeps, body: any, sessionHeader: string | null): Promise<{ status: number; body: unknown }> {
  const { server } = deps;
  const now = deps.now();
  try {
    if (!body || typeof body.action !== 'string') return { status: 400, body: { error: 'action' } };
    if (body.action === 'signIn') {
      let platformUserId: string | null = null;
      if (body.platformToken) {
        platformUserId = await deps.verifyPlatformToken(String(body.platformToken));
        if (!platformUserId) return { status: 401, body: { error: 'bad-platform-token' } };
      }
      const r = await server.signIn({ platformUserId, guestId: String(body.guestId ?? ''), displayName: String(body.displayName ?? 'Player') }, platformUserId);
      return { status: 200, body: { ...r, sessionToken: await signSession(deps.sessionSecret, r.accountId, now) } };
    }
    const caller = await verifySession(deps.sessionSecret, sessionHeader, now);
    if (!caller) return { status: 401, body: { error: 'session' } };
    switch (body.action) {
      case 'saveProgress': return { status: 200, body: await server.saveProgress(caller, body.profile) };
      case 'offlineShops': return { status: 200, body: await server.offlineShops(caller, body.query) };
      case 'offlineRobbery': return { status: 200, body: { amount: await server.offlineRobbery(caller, String(body.ownerAccountId), Array.isArray(body.robberAccountIds) ? body.robberAccountIds.map(String) : [], Array.isArray(body.robberNames) ? body.robberNames.map(String) : [], Number(body.requestedAmount)) } };
      case 'robberiesSeen': await server.robberiesSeen(caller, Array.isArray(body.ids) ? body.ids.map(String) : []); return { status: 200, body: { ok: true } };
      case 'logEvent': await server.logEvent(caller, String(body.name), body.props); return { status: 200, body: { ok: true } };
      default: return { status: 400, body: { error: 'action' } };
    }
  } catch (e) {
    if (e instanceof ServerError) return { status: e.status, body: { error: e.message } };
    console.error(e);
    return { status: 500, body: { error: 'internal' } };
  }
}
