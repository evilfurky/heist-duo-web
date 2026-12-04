import { BUSINESS_TYPES } from '../../content/businessTypes';
import { ECONOMY } from '../../content/economy';
import { defaultProfile, type OfflineShopSeed } from '../../sim/Sim';
import type { PlayerProfile } from '../../sim/types';
import type { Identity, OfflineShopQuery, RobberyRecord, SaveResult, SignInResult } from '../Backend';
import { offlineIncome, raidAmount, validateSave } from '../rules';
import type { ServerStore } from './ServerStore';

export class ServerError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/**
 * Every server-side game rule (§5.3), independent of storage and transport. The Edge Functions
 * call these handlers after checking the session token; LocalMockBackend calls them directly.
 * Callers pass the authenticated account id: handlers never trust ids from the request body.
 */
export class GameServer {
  constructor(private readonly store: ServerStore, private readonly clock: () => number = () => Date.now()) {}

  /**
   * Signs in a guest or a platform user. `verifiedPlatformUserId` must come from a verified
   * CrazyGames token (null for guests). Guest progress merges into the account on first login.
   */
  async signIn(identity: Identity, verifiedPlatformUserId: string | null): Promise<SignInResult> {
    const now = this.clock();
    const accountId = verifiedPlatformUserId ? `cg-${verifiedPlatformUserId}` : identity.guestId;
    // Guests can only claim guest ids (never another player's platform account or a seeded id).
    if (!verifiedPlatformUserId && !/^guest-[\w-]{1,64}$/.test(accountId)) throw new ServerError(400, 'bad-guest-id');
    if (!/^[\w-]{3,80}$/.test(accountId)) throw new ServerError(400, 'bad-id');
    let stored = await this.store.getPlayer(accountId);
    let isNew = false;
    if (!stored && verifiedPlatformUserId) {
      const guest = await this.store.getPlayer(identity.guestId);
      if (guest && identity.guestId.startsWith('guest-')) {
        guest.profile.accountId = accountId;
        stored = guest;
        await this.store.deletePlayer(identity.guestId);
      }
    }
    if (!stored) {
      isNew = true;
      stored = { profile: defaultProfile(accountId, identity.displayName), lastSavedAt: now, lastIncomeTick: now, lastSeen: now, createdAt: now, protectedUntil: now + ECONOMY.newPlayerProtectionSeconds * 1000, saveTimes: [] };
    }
    stored.profile.name = identity.displayName.slice(0, 24) || 'Player';
    const income = isNew ? 0 : offlineIncome(stored.profile, stored.lastIncomeTick, now, BUSINESS_TYPES[stored.profile.business].incomeMultiplier);
    stored.profile.vault += income;
    stored.lastIncomeTick = now;
    stored.lastSeen = now;
    stored.lastSavedAt = now;
    await this.store.putPlayer(accountId, stored);
    const robberies: RobberyRecord[] = (await this.store.unseenRobberies(accountId)).map(({ id, robberNames, amount, at }) => ({ id, robberNames, amount, at }));
    return { accountId, profile: structuredClone(stored.profile), offlineIncome: income, robberies, isNew };
  }

  async saveProgress(caller: string, profile: PlayerProfile): Promise<SaveResult> {
    if (profile.accountId !== caller) throw new ServerError(403, 'not-your-account');
    const now = this.clock();
    const stored = await this.store.getPlayer(caller);
    if (!stored) return { ok: false, reason: 'unknown-account', profile };
    const res = validateSave(stored, profile, now);
    stored.saveTimes = [...stored.saveTimes.filter((t) => now - t < 60_000), now];
    if (res.ok) {
      stored.profile = structuredClone(res.profile);
      stored.lastSavedAt = now;
      stored.lastIncomeTick = now;
      stored.lastSeen = now;
    }
    await this.store.putPlayer(caller, stored);
    return res.ok ? { ok: true, profile: res.profile } : { ok: false, reason: res.reason, profile: structuredClone(res.profile) };
  }

  /** Async raids (§5.3): level ±2, unprotected, offline income on, not raided by caller in 5 min. */
  async offlineShops(caller: string, q: OfflineShopQuery): Promise<OfflineShopSeed[]> {
    const now = this.clock();
    const count = Math.max(0, Math.min(8, Math.floor(q.count)));
    const out: OfflineShopSeed[] = [];
    for (const [id, s] of await this.store.raidCandidates(q.level - 2, q.level + 2, now, count * 4 + 8)) {
      if (id === caller || q.excludeAccountIds.includes(id)) continue;
      if (now - (await this.store.lastRaid(caller, id)) < ECONOMY.reRobTargetCooldownSeconds * 1000) continue;
      if (now - s.lastSeen < 120_000 && !id.startsWith('offline-')) continue; // probably online right now
      out.push({ accountId: id, ownerName: s.profile.name, level: s.profile.shopLevel, business: s.profile.business, vault: s.profile.vault });
      if (out.length >= count) break;
    }
    return out;
  }

  /** Moves cash out of an offline shop's stored vault (never more than it holds) and logs it. */
  async offlineRobbery(caller: string, ownerAccountId: string, robberAccountIds: string[], robberNames: string[], requestedAmount: number): Promise<number> {
    if (!robberAccountIds.includes(caller)) throw new ServerError(403, 'caller-not-robber');
    const now = this.clock();
    const owner = await this.store.getPlayer(ownerAccountId);
    // Protection only keeps a shop out of new rooms; a shop already placed in a room can be robbed.
    if (!owner || !owner.profile.offlineIncomeEnabled) return 0;
    if (now - (await this.store.lastRaid(caller, ownerAccountId)) < ECONOMY.reRobTargetCooldownSeconds * 1000) return 0;
    const amount = raidAmount(owner.profile.vault, Number.isFinite(requestedAmount) ? requestedAmount : 0);
    owner.profile.vault -= amount;
    // Seeded local owners recover fast so raids stay available in the mock.
    owner.protectedUntil = now + (ownerAccountId.startsWith('offline-') ? 60_000 : ECONOMY.offlineRobProtectionSeconds * 1000);
    await this.store.putPlayer(ownerAccountId, owner);
    // One payout per robber and shop every 5 minutes, so a modified client cannot drain a vault.
    for (const r of robberAccountIds.slice(0, 2)) await this.store.setLastRaid(r, ownerAccountId, now);
    await this.store.addRobbery({ id: `${now}-${Math.random().toString(36).slice(2, 8)}`, ownerId: ownerAccountId, robberIds: robberAccountIds.slice(0, 2), robberNames: robberNames.slice(0, 2).map((n) => n.slice(0, 24)), amount, at: now, seen: false });
    return amount;
  }

  async robberiesSeen(caller: string, ids: string[]): Promise<void> {
    await this.store.markRobberiesSeen(caller, ids.slice(0, 50));
  }

  async logEvent(caller: string, name: string, props?: Record<string, unknown>): Promise<void> {
    if (!/^[a-z0-9_]{1,40}$/.test(name)) return;
    const json = props ? JSON.stringify(props) : '';
    await this.store.addEvent({ accountId: caller, name, at: this.clock(), props: json.length < 2000 ? props : undefined });
  }
}
