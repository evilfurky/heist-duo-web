import type { StoredPlayer } from '../rules';
import type { ServerStore, StoredEvent, StoredRobbery } from './ServerStore';

/** Minimal key-value storage so the mock runs in the browser (localStorage) and in Node (memory). */
export interface KeyValueStore { get(key: string): string | null; set(key: string, value: string): void }

interface Db {
  players: Record<string, StoredPlayer>;
  robberies: StoredRobbery[];
  /** robber account -> owner account -> last raid time (ms) */
  raidHistory: Record<string, Record<string, number>>;
  events: StoredEvent[];
}

const DB_KEY = 'heistduo.mockdb.v1';

/** ServerStore over a single JSON document in a key-value store (local mock backend). */
export class KvServerStore implements ServerStore {
  private db: Db;

  constructor(private readonly kv: KeyValueStore) {
    this.db = this.read();
  }

  private read(): Db {
    try {
      const raw = this.kv.get(DB_KEY);
      if (raw) return JSON.parse(raw) as Db;
    } catch { /* corrupted: start fresh */ }
    return { players: {}, robberies: [], raidHistory: {}, events: [] };
  }

  private write(): void {
    if (this.db.events.length > 500) this.db.events = this.db.events.slice(-500);
    if (this.db.robberies.length > 200) this.db.robberies = this.db.robberies.slice(-200);
    this.kv.set(DB_KEY, JSON.stringify(this.db));
  }

  hasPlayersWithPrefix(prefix: string): boolean { return Object.keys(this.db.players).some((k) => k.startsWith(prefix)); }
  peek(id: string): StoredPlayer | undefined { return this.db.players[id]; }

  async getPlayer(id: string): Promise<StoredPlayer | null> { const p = this.db.players[id]; return p ? structuredClone(p) : null; }
  async putPlayer(id: string, p: StoredPlayer): Promise<void> { this.db.players[id] = structuredClone(p); this.write(); }
  async deletePlayer(id: string): Promise<void> { delete this.db.players[id]; this.write(); }

  async raidCandidates(minLevel: number, maxLevel: number, now: number, limit: number): Promise<[string, StoredPlayer][]> {
    return Object.entries(this.db.players)
      .filter(([, s]) => s.profile.offlineIncomeEnabled && s.profile.shopLevel >= minLevel && s.profile.shopLevel <= maxLevel && s.protectedUntil <= now)
      .slice(0, limit)
      .map(([id, s]) => [id, structuredClone(s)]);
  }

  async addRobbery(r: StoredRobbery): Promise<void> { this.db.robberies.push(r); this.write(); }
  async unseenRobberies(ownerId: string): Promise<StoredRobbery[]> { return this.db.robberies.filter((r) => r.ownerId === ownerId && !r.seen).map((r) => ({ ...r })); }
  async markRobberiesSeen(ownerId: string, ids: string[]): Promise<void> {
    for (const r of this.db.robberies) if (r.ownerId === ownerId && ids.includes(r.id)) r.seen = true;
    this.write();
  }
  async lastRaid(robberId: string, ownerId: string): Promise<number> { return this.db.raidHistory[robberId]?.[ownerId] ?? 0; }
  async setLastRaid(robberId: string, ownerId: string, at: number): Promise<void> { (this.db.raidHistory[robberId] ??= {})[ownerId] = at; this.write(); }
  async addEvent(e: StoredEvent): Promise<void> {
    this.db.events.push(e);
    if (this.db.events.length % 20 === 0) this.write();
  }
}
