import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../../src/content/economy';
import { LocalMockBackend, MemoryStore } from '../../src/backend/LocalMockBackend';
import { validateSave, offlineIncome } from '../../src/backend/rules';
import { defaultProfile } from '../../src/sim/Sim';

describe('backend rules', () => {
  it('rejects implausible currency jumps and accepts normal play', () => {
    const now = 1_000_000;
    const prev = { profile: defaultProfile('a', 'A'), lastSavedAt: now - 60_000, lastIncomeTick: now, lastSeen: now, createdAt: now, protectedUntil: 0, saveTimes: [] };
    const ok = validateSave(prev, { ...prev.profile, bank: 5000 }, now);
    expect(ok.ok).toBe(true);
    const cheat = validateSave(prev, { ...prev.profile, bank: 10_000_000 }, now);
    expect(cheat.ok).toBe(false);
    const skip = validateSave(prev, { ...prev.profile, shopLevel: 5 }, now);
    expect(skip.ok).toBe(false);
    const neg = validateSave(prev, { ...prev.profile, cash: -1 }, now);
    expect(neg.ok).toBe(false);
  });

  it('caps offline income and honours the toggle', () => {
    const p = defaultProfile('a', 'A');
    const week = 7 * 24 * 3_600_000;
    const capped = offlineIncome(p, 0, week, 1);
    const eight = offlineIncome(p, 0, ECONOMY.offlineIncomeCapHours * 3_600_000, 1);
    expect(capped).toBe(eight);
    expect(offlineIncome({ ...p, offlineIncomeEnabled: false }, 0, week, 1)).toBe(0);
  });
});

describe('LocalMockBackend', () => {
  it('persists progress, notifies robbed owners, and merges guests into accounts', async () => {
    let now = 10_000_000;
    const store = new MemoryStore();
    const be = new LocalMockBackend(store, () => now);
    const s1 = await be.signIn({ platformUserId: null, guestId: 'guest-1', displayName: 'Guesty' });
    expect(s1.isNew).toBe(true);
    now += 120_000;
    const saved = await be.saveProgress({ ...s1.profile, bank: 1234 });
    expect(saved.ok).toBe(true);

    // Async raid on an offline shop.
    const offline = await be.fetchOfflineShops({ level: 1, excludeAccountIds: [], robberAccountId: 'guest-1', count: 4 });
    expect(offline.length).toBeGreaterThan(0);
    const target = offline[0]!;
    const moved = await be.recordOfflineRobbery(target.accountId, ['guest-1'], ['Guesty'], 999999);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThanOrEqual(target.vault);
    const again = await be.fetchOfflineShops({ level: 1, excludeAccountIds: [], robberAccountId: 'guest-1', count: 20 });
    expect(again.some((x) => x.accountId === target.accountId)).toBe(false); // 5-minute rule

    // A real player's shop robbed while offline: notified at next login.
    now += 600_000;
    const victim = await be.signIn({ platformUserId: null, guestId: 'guest-2', displayName: 'Victim' });
    now += 1000;
    await be.saveProgress({ ...victim.profile, vault: 500 });
    await be.recordOfflineRobbery('guest-2', ['guest-1'], ['Guesty'], 300);
    now += 3_600_000;
    const back = await be.signIn({ platformUserId: null, guestId: 'guest-2', displayName: 'Victim' });
    expect(back.robberies).toHaveLength(1);
    expect(back.offlineIncome).toBeGreaterThan(0);
    await be.markRobberiesSeen('guest-2', back.robberies.map((r) => r.id));
    const third = await be.signIn({ platformUserId: null, guestId: 'guest-2', displayName: 'Victim' });
    expect(third.robberies).toHaveLength(0);

    // Guest logs in with a CrazyGames account: progress moves over.
    const merged = await be.signIn({ platformUserId: 'cg42', guestId: 'guest-1', displayName: 'Real' });
    expect(merged.accountId).toBe('cg-cg42');
    expect(merged.profile.bank).toBe(1234);

    // Survives a "reload" (new backend instance on the same storage).
    const be2 = new LocalMockBackend(store, () => now);
    const reloaded = await be2.signIn({ platformUserId: 'cg42', guestId: 'guest-1', displayName: 'Real' });
    expect(reloaded.profile.bank).toBe(1234);
  });
});
