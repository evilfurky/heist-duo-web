import { BUSINESS_TYPES } from '../content/businessTypes';
import { ECONOMY } from '../content/economy';
import { BOT_NAMES } from '../content/bots';
import { shopLevel } from '../content/shopLevels';
import { defaultProfile, type OfflineShopSeed } from '../sim/Sim';
import type { PlayerProfile } from '../sim/types';
import type { Backend, Identity, OfflineShopQuery, RobberyRecord, SaveResult, SignInResult } from './Backend';
import { offlineIncome, raidAmount, validateSave, type StoredPlayer } from './rules';

/** Minimal key-value storage so the mock runs in the browser (localStorage) and in Node (memory). */
export interface KeyValueStore { get(key: string): string | null; set(key: string, value: string): void }

export class MemoryStore implements KeyValueStore {
  private readonly m = new Map<string, string>();
  get(key: string): string | null { return this.m.get(key) ?? null; }
  set(key: string, value: string): void { this.m.set(key, value); }
}

interface Db {
  players: Record<string, StoredPlayer>;
  robberies: (RobberyRecord & { ownerId: string; seen: boolean; robberIds: string[] })[];
  /** robber account -> owner account -> last raid time (ms) */
  raidHistory: Record<string, Record<string, number>>;
  events: { accountId: string; name: string; at: number; props?: Record<string, unknown> }[];
}

const DB_KEY = 'heistduo.mockdb.v1';

/**
 * Local stand-in for Supabase (§5): same rules as the Edge Functions, stored in localStorage.
 * Seeds a few fake offline players so async raids work without any accounts.
 */
export class LocalMockBackend implements Backend {
  readonly name = 'local-mock';
  private db: Db;

  constructor(private readonly store: KeyValueStore, private readonly clock: () => number = () => Date.now()) {
    this.db = this.read();
    this.seedOfflinePlayers();
  }

  private read(): Db {
    try {
      const raw = this.store.get(DB_KEY);
      if (raw) return JSON.parse(raw) as Db;
    } catch { /* corrupted: start fresh */ }
    return { players: {}, robberies: [], raidHistory: {}, events: [] };
  }

  private write(): void {
    if (this.db.events.length > 500) this.db.events = this.db.events.slice(-500);
    if (this.db.robberies.length > 200) this.db.robberies = this.db.robberies.slice(-200);
    this.store.set(DB_KEY, JSON.stringify(this.db));
  }

  private seedOfflinePlayers(): void {
    if (Object.keys(this.db.players).some((k) => k.startsWith('offline-'))) return;
    const now = this.clock();
    for (let i = 0; i < 10; i++) {
      const name = `${BOT_NAMES[(i * 7 + 3) % BOT_NAMES.length]}${10 + i}`;
      const p = defaultProfile(`offline-${i}`, name);
      p.shopLevel = 1 + (i % 6);
      p.vault = Math.floor(shopLevel(p.shopLevel).vaultCap * 0.6);
      p.business = p.shopLevel >= 5 ? 'tech' : p.shopLevel >= 3 ? 'bookstore' : 'market';
      this.db.players[p.accountId] = { profile: p, lastSavedAt: now, lastIncomeTick: now, lastSeen: now - 3_600_000, createdAt: now - 86_400_000, protectedUntil: 0, saveTimes: [] };
    }
    this.write();
  }

  async signIn(identity: Identity): Promise<SignInResult> {
    const now = this.clock();
    // CrazyGames users are keyed by platform id; guests by guest id. A guest that logs in is merged.
    const accountId = identity.platformUserId ? `cg-${identity.platformUserId}` : identity.guestId;
    let stored = this.db.players[accountId];
    let isNew = false;
    if (!stored && identity.platformUserId && this.db.players[identity.guestId]) {
      stored = this.db.players[identity.guestId];
      delete this.db.players[identity.guestId];
      if (stored) { stored.profile.accountId = accountId; this.db.players[accountId] = stored; }
    }
    if (!stored) {
      isNew = true;
      stored = { profile: defaultProfile(accountId, identity.displayName), lastSavedAt: now, lastIncomeTick: now, lastSeen: now, createdAt: now, protectedUntil: now + ECONOMY.newPlayerProtectionSeconds * 1000, saveTimes: [] };
      this.db.players[accountId] = stored;
    }
    stored.profile.name = identity.displayName;
    const income = isNew ? 0 : offlineIncome(stored.profile, stored.lastIncomeTick, now, BUSINESS_TYPES[stored.profile.business].incomeMultiplier);
    stored.profile.vault += income;
    stored.lastIncomeTick = now;
    stored.lastSeen = now;
    stored.lastSavedAt = now;
    const robberies = this.db.robberies.filter((r) => r.ownerId === accountId && !r.seen).map(({ id, robberNames, amount, at }) => ({ id, robberNames, amount, at }));
    this.write();
    return { accountId, profile: structuredClone(stored.profile), offlineIncome: income, robberies, isNew };
  }

  async saveProgress(profile: PlayerProfile): Promise<SaveResult> {
    const now = this.clock();
    const stored = this.db.players[profile.accountId];
    if (!stored) return { ok: false, reason: 'unknown-account', profile };
    const res = validateSave(stored, profile, now);
    stored.saveTimes = [...stored.saveTimes.filter((t) => now - t < 60_000), now];
    if (res.ok) {
      stored.profile = structuredClone(res.profile);
      stored.lastSavedAt = now;
      stored.lastIncomeTick = now;
      stored.lastSeen = now;
    }
    this.write();
    return res.ok ? { ok: true, profile: res.profile } : { ok: false, reason: res.reason, profile: structuredClone(res.profile) };
  }

  async fetchOfflineShops(q: OfflineShopQuery): Promise<OfflineShopSeed[]> {
    const now = this.clock();
    const history = this.db.raidHistory[q.robberAccountId] ?? {};
    const out: OfflineShopSeed[] = [];
    for (const [id, s] of Object.entries(this.db.players)) {
      if (q.excludeAccountIds.includes(id) || id === q.robberAccountId) continue;
      if (!s.profile.offlineIncomeEnabled) continue; // the toggle disables offline income and offline robbery
      if (Math.abs(s.profile.shopLevel - q.level) > 2) continue;
      if (s.protectedUntil > now) continue;
      if (now - (history[id] ?? 0) < ECONOMY.reRobTargetCooldownSeconds * 1000) continue;
      if (now - s.lastSeen < 120_000 && !id.startsWith('offline-')) continue; // probably online
      out.push({ accountId: id, ownerName: s.profile.name, level: s.profile.shopLevel, business: s.profile.business, vault: s.profile.vault });
      if (out.length >= q.count) break;
    }
    return out;
  }

  async recordOfflineRobbery(ownerAccountId: string, robberAccountIds: string[], robberNames: string[], requestedAmount: number): Promise<number> {
    const now = this.clock();
    const owner = this.db.players[ownerAccountId];
    if (!owner) return 0;
    const amount = raidAmount(owner.profile.vault, requestedAmount);
    owner.profile.vault -= amount;
    owner.protectedUntil = now + ECONOMY.offlineRobProtectionSeconds * 1000;
    for (const r of robberAccountIds) (this.db.raidHistory[r] ??= {})[ownerAccountId] = now;
    // Offline seed players regain their vault over time so raids stay available locally.
    if (ownerAccountId.startsWith('offline-')) owner.protectedUntil = now + 60_000;
    this.db.robberies.push({ id: `${now}-${Math.random().toString(36).slice(2, 6)}`, ownerId: ownerAccountId, robberIds: robberAccountIds, robberNames, amount, at: now, seen: false });
    this.write();
    return amount;
  }

  async markRobberiesSeen(accountId: string, ids: string[]): Promise<void> {
    for (const r of this.db.robberies) if (r.ownerId === accountId && ids.includes(r.id)) r.seen = true;
    this.write();
  }

  logEvent(accountId: string, name: string, props?: Record<string, unknown>): void {
    this.db.events.push({ accountId, name, at: this.clock(), props });
    if (this.db.events.length % 20 === 0) this.write();
  }

  /** Test helper: how a mock "owner" would see the world. */
  debugPlayer(id: string): StoredPlayer | undefined {
    return this.db.players[id];
  }
}

export class LocalStorageStore implements KeyValueStore {
  get(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
  set(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* full or blocked */ } }
}
