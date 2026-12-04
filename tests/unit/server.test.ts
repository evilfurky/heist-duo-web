import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/backend/LocalMockBackend';
import { signSession, verifyCrazyGamesToken, verifySession, _test } from '../../src/backend/server/auth';
import { GameServer, ServerError } from '../../src/backend/server/GameServer';
import { KvServerStore } from '../../src/backend/server/KvServerStore';
import { ECONOMY } from '../../src/content/economy';

const identity = (guestId: string, name: string) => ({ platformUserId: null, guestId, displayName: name });

describe('GameServer (Edge Function handlers)', () => {
  it('async raid: an offline shop gets robbed and the owner is notified at next login', async () => {
    let now = 1_000_000_000;
    const server = new GameServer(new KvServerStore(new MemoryStore()), () => now);
    const owner = await server.signIn(identity('guest-owner', 'Owner'), null);
    const p = { ...owner.profile, vault: 500 };
    now += 60_000;
    expect((await server.saveProgress(owner.accountId, p)).ok).toBe(true);
    // Owner is new-player protected; after that, and after going offline, the shop is raidable.
    now += ECONOMY.newPlayerProtectionSeconds * 1000 + 5 * 60_000;
    const robber = await server.signIn(identity('guest-robber', 'Robber'), null);
    const shops = await server.offlineShops(robber.accountId, { level: 1, excludeAccountIds: [], robberAccountId: robber.accountId, count: 4 });
    expect(shops.map((s) => s.accountId)).toContain(owner.accountId);
    const amount = await server.offlineRobbery(robber.accountId, owner.accountId, [robber.accountId], ['Robber'], 999_999);
    expect(amount).toBeGreaterThan(0);
    expect(amount).toBeLessThanOrEqual(500); // never more than the stored vault
    // Same robber again inside 5 minutes: nothing moves, and the shop is not offered again.
    expect(await server.offlineRobbery(robber.accountId, owner.accountId, [robber.accountId], ['Robber'], 999_999)).toBe(0);
    const again = await server.offlineShops(robber.accountId, { level: 1, excludeAccountIds: [], robberAccountId: robber.accountId, count: 4 });
    expect(again.map((s) => s.accountId)).not.toContain(owner.accountId);
    // Owner logs back in and sees the notification.
    now += 60_000;
    const back = await server.signIn(identity('guest-owner', 'Owner'), null);
    expect(back.robberies).toHaveLength(1);
    expect(back.robberies[0]!.robberNames).toEqual(['Robber']);
    expect(back.robberies[0]!.amount).toBe(amount);
    await server.robberiesSeen(back.accountId, [back.robberies[0]!.id]);
    expect((await server.signIn(identity('guest-owner', 'Owner'), null)).robberies).toHaveLength(0);
  });

  it('rejects saves for someone else and robberies the caller did not take part in', async () => {
    const server = new GameServer(new KvServerStore(new MemoryStore()));
    const a = await server.signIn(identity('guest-aaaa', 'A'), null);
    const b = await server.signIn(identity('guest-bbbb', 'B'), null);
    await expect(server.saveProgress(b.accountId, a.profile)).rejects.toBeInstanceOf(ServerError);
    await expect(server.offlineRobbery(b.accountId, a.accountId, [a.accountId], ['A'], 100)).rejects.toBeInstanceOf(ServerError);
  });

  it('merges guest progress into the platform account on first login', async () => {
    const server = new GameServer(new KvServerStore(new MemoryStore()));
    const g = await server.signIn(identity('guest-merge', 'Guest'), null);
    await server.saveProgress(g.accountId, { ...g.profile, bank: 900 });
    const acc = await server.signIn({ platformUserId: 'cg123', guestId: 'guest-merge', displayName: 'Real' }, 'cg123');
    expect(acc.accountId).toBe('cg-cg123');
    expect(acc.profile.bank).toBe(900);
  });
});

describe('auth tokens', () => {
  it('session tokens verify, and forged or expired ones are rejected', async () => {
    const t = await signSession('secret-1', 'guest-x', 1_000_000, 60);
    expect(await verifySession('secret-1', t, 1_000_000)).toBe('guest-x');
    expect(await verifySession('other-secret', t, 1_000_000)).toBeNull();
    expect(await verifySession('secret-1', t, 1_000_000 + 61_000)).toBeNull();
    const [body, sig] = t.split('.');
    const forged = _test.b64url(new TextEncoder().encode(JSON.stringify({ sub: 'admin', exp: 9e9 })));
    expect(await verifySession('secret-1', `${forged}.${sig}`, 1_000_000)).toBeNull();
    expect(body).toBeTruthy();
  });

  it('verifies an RS256 platform token against the public key', async () => {
    const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const spki = new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey));
    const pem = `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...spki))}\n-----END PUBLIC KEY-----`;
    const enc = (o: unknown) => _test.b64url(new TextEncoder().encode(JSON.stringify(o)));
    const make = async (claims: unknown) => {
      const head = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc(claims)}`;
      const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(head)));
      return `${head}.${_test.b64url(sig)}`;
    };
    const now = 1_700_000_000_000;
    const good = await make({ userId: 'u42', username: 'Furry', exp: now / 1000 + 600 });
    expect(await verifyCrazyGamesToken(good, pem, now)).toMatchObject({ userId: 'u42', username: 'Furry' });
    expect(await verifyCrazyGamesToken(good, pem, now + 601_000)).toBeNull();
    const parts = good.split('.');
    const tampered = `${parts[0]}.${enc({ userId: 'someone-else', exp: now / 1000 + 600 })}.${parts[2]}`;
    expect(await verifyCrazyGamesToken(tampered, pem, now)).toBeNull();
  });
});

describe('SupabaseBackend → api Edge Function routing (fetch mocked)', () => {
  it('signs in, saves, raids and notifies through the same API the Edge Function serves', async () => {
    const { handleApi } = await import('../../src/backend/server/api');
    const { SupabaseBackend } = await import('../../src/backend/SupabaseBackend');
    let now = 2_000_000_000;
    const deps = {
      server: new GameServer(new KvServerStore(new MemoryStore()), () => now),
      sessionSecret: 'test-secret',
      verifyPlatformToken: async (t: string) => (t === 'good-cg-token' ? 'cg777' : null),
      now: () => now,
    };
    const calls: string[] = [];
    const fakeFetch = (async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      const body = JSON.parse(init.body);
      calls.push(body.action);
      const r = await handleApi(deps, body, init.headers['x-session'] ?? null);
      return { ok: r.status === 200, status: r.status, json: async () => r.body };
    }) as unknown as typeof fetch;
    const cfg = { url: 'https://example.supabase.co', anonKey: 'anon' };

    const owner = new SupabaseBackend(cfg, fakeFetch);
    const o = await owner.signIn({ platformUserId: 'cg777', platformToken: 'good-cg-token', guestId: 'guest-abcd', displayName: 'Owner' });
    expect(o.accountId).toBe('cg-cg777');
    now += 60_000;
    expect((await owner.saveProgress({ ...o.profile, vault: 400 })).ok).toBe(true);

    const robber = new SupabaseBackend(cfg, fakeFetch);
    const r = await robber.signIn({ platformUserId: null, guestId: 'guest-robber1', displayName: 'Robber' });
    now += ECONOMY.newPlayerProtectionSeconds * 1000 + 10 * 60_000;
    const shops = await robber.fetchOfflineShops({ level: 1, excludeAccountIds: [], robberAccountId: r.accountId, count: 4 });
    expect(shops.map((s) => s.accountId)).toContain('cg-cg777');
    const got = await robber.recordOfflineRobbery('cg-cg777', [r.accountId], ['Robber'], 300);
    expect(got).toBeGreaterThan(0);
    // A robber cannot save the owner's profile, even with a valid session of their own.
    await expect(robber.saveProgress({ ...o.profile, bank: 1e6 })).rejects.toThrow(/403/);
    // A forged platform token is refused.
    await expect(new SupabaseBackend(cfg, fakeFetch).signIn({ platformUserId: 'cg777', platformToken: 'forged', guestId: 'guest-zzzz', displayName: 'X' })).rejects.toThrow(/401/);

    const back = await new SupabaseBackend(cfg, fakeFetch).signIn({ platformUserId: 'cg777', platformToken: 'good-cg-token', guestId: 'guest-abcd', displayName: 'Owner' });
    expect(back.robberies.map((x) => x.amount)).toEqual([got]);
    expect(calls).toContain('offlineRobbery');
  });

  it('the bundled Edge Function module matches the source rules', async () => {
    // @ts-expect-error generated plain-JS bundle has no type declarations
    const mod = await import('../../supabase/functions/_shared/game.js');
    const server = new mod.GameServer(new KvServerStore(new MemoryStore()));
    const r = await server.signIn({ platformUserId: null, guestId: 'guest-bundle', displayName: 'B' }, null);
    expect(r.accountId).toBe('guest-bundle');
    expect(typeof mod.handleApi).toBe('function');
  });
});
