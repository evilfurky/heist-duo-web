import type { OfflineShopSeed } from '../sim/Sim';
import type { PlayerProfile } from '../sim/types';

/** Persistence and server-validated writes (§5). Implementations: LocalMockBackend, SupabaseBackend. */
export interface Identity {
  /** Platform account id (CrazyGames), or null for guests. */
  platformUserId: string | null;
  platformToken?: string;
  guestId: string;
  displayName: string;
}

export interface SignInResult {
  accountId: string;
  profile: PlayerProfile;
  /** Offline income credited at login (server-computed). */
  offlineIncome: number;
  /** Robberies of this player's shop while they were away. */
  robberies: RobberyRecord[];
  isNew: boolean;
}

export interface RobberyRecord { id: string; robberNames: string[]; amount: number; at: number }

export interface SaveResult { ok: boolean; reason?: string; profile: PlayerProfile }

export interface OfflineShopQuery { level: number; excludeAccountIds: string[]; robberAccountId: string; count: number }

export interface Backend {
  readonly name: string;
  signIn(identity: Identity): Promise<SignInResult>;
  /** Save progress. The backend validates currency deltas and returns the accepted profile. */
  saveProgress(profile: PlayerProfile): Promise<SaveResult>;
  /** Async raids: offline shops to place on free lots. */
  fetchOfflineShops(q: OfflineShopQuery): Promise<OfflineShopSeed[]>;
  /** A successful raid on an offline shop. Returns the amount actually moved from the vault. */
  recordOfflineRobbery(ownerAccountId: string, robberAccountIds: string[], robberNames: string[], requestedAmount: number): Promise<number>;
  markRobberiesSeen(accountId: string, ids: string[]): Promise<void>;
  logEvent(accountId: string, name: string, props?: Record<string, unknown>): void;
}
