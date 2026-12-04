import type { OfflineShopSeed } from '../sim/Sim';
import type { PlayerProfile } from '../sim/types';
import type { Backend, Identity, OfflineShopQuery, SaveResult, SignInResult } from './Backend';

export interface SupabaseConfig { url: string; anonKey: string }

/**
 * Supabase backend (P8). Every call goes to the single `api` Edge Function
 * (supabase/functions/api), which runs the same GameServer rules as LocalMockBackend.
 * Not wired in the test builds: credentials are only requested once online testing starts.
 */
export class SupabaseBackend implements Backend {
  readonly name = 'supabase';
  private session: string | undefined;

  constructor(private readonly cfg: SupabaseConfig, private readonly fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  private async call<T>(action: string, body: Record<string, unknown>): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json', apikey: this.cfg.anonKey, authorization: `Bearer ${this.cfg.anonKey}` };
    if (this.session) headers['x-session'] = this.session;
    const res = await this.fetchFn(`${this.cfg.url}/functions/v1/api`, { method: 'POST', headers, body: JSON.stringify({ action, ...body }) });
    if (!res.ok) throw new Error(`${action} failed: ${res.status}`);
    return (await res.json()) as T;
  }

  async signIn(identity: Identity): Promise<SignInResult> {
    const r = await this.call<SignInResult & { sessionToken: string }>('signIn', { guestId: identity.guestId, displayName: identity.displayName, platformToken: identity.platformToken });
    this.session = r.sessionToken;
    return { accountId: r.accountId, profile: r.profile, offlineIncome: r.offlineIncome, robberies: r.robberies, isNew: r.isNew };
  }

  saveProgress(profile: PlayerProfile): Promise<SaveResult> { return this.call('saveProgress', { profile }); }
  fetchOfflineShops(query: OfflineShopQuery): Promise<OfflineShopSeed[]> { return this.call('offlineShops', { query }); }
  recordOfflineRobbery(ownerAccountId: string, robberAccountIds: string[], robberNames: string[], requestedAmount: number): Promise<number> {
    return this.call<{ amount: number }>('offlineRobbery', { ownerAccountId, robberAccountIds, robberNames, requestedAmount }).then((r) => r.amount);
  }
  async markRobberiesSeen(_accountId: string, ids: string[]): Promise<void> { await this.call('robberiesSeen', { ids }); }
  logEvent(_accountId: string, name: string, props?: Record<string, unknown>): void {
    void this.call('logEvent', { name, props }).catch(() => undefined);
  }
}
