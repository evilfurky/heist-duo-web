import type { OfflineShopSeed } from '../sim/Sim';
import type { PlayerProfile } from '../sim/types';
import type { Backend, Identity, OfflineShopQuery, SaveResult, SignInResult } from './Backend';

export interface SupabaseConfig { url: string; anonKey: string }

/**
 * Supabase backend (P8). All writes go through Edge Functions (never direct table writes).
 * Not wired in the test builds: credentials are only requested once online testing starts.
 * Each method maps 1:1 to an Edge Function in supabase/functions/.
 */
export class SupabaseBackend implements Backend {
  readonly name = 'supabase';
  constructor(private readonly cfg: SupabaseConfig, private readonly fetchFn: typeof fetch = fetch) {}

  private async call<T>(fn: string, body: unknown, token?: string): Promise<T> {
    const res = await this.fetchFn(`${this.cfg.url}/functions/v1/${fn}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: this.cfg.anonKey, authorization: `Bearer ${token ?? this.cfg.anonKey}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${fn} failed: ${res.status}`);
    return (await res.json()) as T;
  }

  private token: string | undefined;

  async signIn(identity: Identity): Promise<SignInResult> {
    const r = await this.call<SignInResult & { sessionToken: string }>('sign-in', identity, identity.platformToken);
    this.token = r.sessionToken;
    return r;
  }

  saveProgress(profile: PlayerProfile): Promise<SaveResult> { return this.call('save-progress', { profile }, this.token); }
  fetchOfflineShops(q: OfflineShopQuery): Promise<OfflineShopSeed[]> { return this.call('offline-shops', q, this.token); }
  recordOfflineRobbery(ownerAccountId: string, robberAccountIds: string[], robberNames: string[], requestedAmount: number): Promise<number> {
    return this.call<{ amount: number }>('offline-robbery', { ownerAccountId, robberAccountIds, robberNames, requestedAmount }, this.token).then((r) => r.amount);
  }
  async markRobberiesSeen(accountId: string, ids: string[]): Promise<void> { await this.call('robberies-seen', { accountId, ids }, this.token); }
  logEvent(accountId: string, name: string, props?: Record<string, unknown>): void {
    void this.call('log-event', { accountId, name, props }, this.token).catch(() => undefined);
  }
}
