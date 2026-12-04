import type { RobberyRecord } from '../Backend';
import type { StoredPlayer } from '../rules';

export interface StoredRobbery extends RobberyRecord { ownerId: string; robberIds: string[]; seen: boolean }
export interface StoredEvent { accountId: string; name: string; at: number; props?: Record<string, unknown> }

/**
 * Storage behind GameServer (§5.2). Two implementations share every game rule:
 * KvServerStore (localStorage or memory, used by LocalMockBackend) and the Postgres store in
 * supabase/functions/_shared (used by the Edge Functions).
 */
export interface ServerStore {
  getPlayer(id: string): Promise<StoredPlayer | null>;
  putPlayer(id: string, p: StoredPlayer): Promise<void>;
  deletePlayer(id: string): Promise<void>;
  /** Players whose shop level is within [minLevel, maxLevel], offline income on, unprotected at `now`. */
  raidCandidates(minLevel: number, maxLevel: number, now: number, limit: number): Promise<[string, StoredPlayer][]>;
  addRobbery(r: StoredRobbery): Promise<void>;
  unseenRobberies(ownerId: string): Promise<StoredRobbery[]>;
  markRobberiesSeen(ownerId: string, ids: string[]): Promise<void>;
  lastRaid(robberId: string, ownerId: string): Promise<number>;
  setLastRaid(robberId: string, ownerId: string, at: number): Promise<void>;
  addEvent(e: StoredEvent): Promise<void>;
}
