import { BOT_NAMES } from '../content/bots';
import { shopLevel } from '../content/shopLevels';
import { defaultProfile, type OfflineShopSeed } from '../sim/Sim';
import type { PlayerProfile } from '../sim/types';
import type { Backend, Identity, OfflineShopQuery, SaveResult, SignInResult } from './Backend';
import type { StoredPlayer } from './rules';
import { GameServer } from './server/GameServer';
import { KvServerStore, type KeyValueStore } from './server/KvServerStore';

export type { KeyValueStore } from './server/KvServerStore';

export class MemoryStore implements KeyValueStore {
  private readonly m = new Map<string, string>();
  get(key: string): string | null { return this.m.get(key) ?? null; }
  set(key: string, value: string): void { this.m.set(key, value); }
}

/**
 * Local stand-in for Supabase (§5): runs the same GameServer handlers as the Edge Functions,
 * with storage in localStorage. Seeds a few fake offline players so async raids work without
 * any accounts. Platform tokens are trusted here (there is no server to verify them).
 */
export class LocalMockBackend implements Backend {
  readonly name = 'local-mock';
  private readonly store: KvServerStore;
  private readonly server: GameServer;
  private caller = '';
  private readonly seeded: Promise<void>;

  constructor(kv: KeyValueStore, private readonly clock: () => number = () => Date.now()) {
    this.store = new KvServerStore(kv);
    this.server = new GameServer(this.store, clock);
    this.seeded = this.seedOfflinePlayers();
  }

  private async seedOfflinePlayers(): Promise<void> {
    if (this.store.hasPlayersWithPrefix('offline-')) return;
    const now = this.clock();
    for (let i = 0; i < 10; i++) {
      const name = `${BOT_NAMES[(i * 7 + 3) % BOT_NAMES.length]}${10 + i}`;
      const p = defaultProfile(`offline-${i}`, name);
      p.shopLevel = 1 + (i % 6);
      p.vault = Math.floor(shopLevel(p.shopLevel).vaultCap * 0.6);
      p.business = p.shopLevel >= 5 ? 'tech' : p.shopLevel >= 3 ? 'bookstore' : 'market';
      await this.store.putPlayer(p.accountId, { profile: p, lastSavedAt: now, lastIncomeTick: now, lastSeen: now - 3_600_000, createdAt: now - 86_400_000, protectedUntil: 0, saveTimes: [] });
    }
  }

  async signIn(identity: Identity): Promise<SignInResult> {
    await this.seeded;
    const r = await this.server.signIn(identity, identity.platformUserId);
    this.caller = r.accountId;
    return r;
  }

  saveProgress(profile: PlayerProfile): Promise<SaveResult> { return this.server.saveProgress(profile.accountId, profile); }
  fetchOfflineShops(q: OfflineShopQuery): Promise<OfflineShopSeed[]> { return this.server.offlineShops(q.robberAccountId, q); }
  recordOfflineRobbery(ownerAccountId: string, robberAccountIds: string[], robberNames: string[], requestedAmount: number): Promise<number> {
    return this.server.offlineRobbery(robberAccountIds[0] ?? this.caller, ownerAccountId, robberAccountIds, robberNames, requestedAmount);
  }
  markRobberiesSeen(accountId: string, ids: string[]): Promise<void> { return this.server.robberiesSeen(accountId, ids); }
  logEvent(accountId: string, name: string, props?: Record<string, unknown>): void { void this.server.logEvent(accountId, name, props); }

  /** Test helper: how a mock "owner" would see the world. */
  debugPlayer(id: string): StoredPlayer | undefined { return this.store.peek(id); }
}

export class LocalStorageStore implements KeyValueStore {
  get(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
  set(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* full or blocked */ } }
}
