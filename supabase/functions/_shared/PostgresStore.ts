// deno-lint-ignore-file
// ServerStore backed by the Postgres tables in supabase/migrations/0001_init.sql.
// Runs inside the `api` Edge Function with the service-role client (bypasses RLS).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

type StoredPlayer = { profile: any; lastSavedAt: number; lastIncomeTick: number; lastSeen: number; createdAt: number; protectedUntil: number; saveTimes: number[] };
type StoredRobbery = { id: string; ownerId: string; robberIds: string[]; robberNames: string[]; amount: number; at: number; seen: boolean };

const toPlayer = (r: any): StoredPlayer => ({
  profile: r.profile, lastSavedAt: Number(r.last_saved_at), lastIncomeTick: Number(r.last_income_tick), lastSeen: Number(r.last_seen),
  createdAt: Number(r.created_at), protectedUntil: Number(r.protected_until), saveTimes: (r.save_times ?? []).map(Number),
});

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export class PostgresStore {
  constructor(private readonly db: SupabaseClient) {}

  async getPlayer(id: string): Promise<StoredPlayer | null> {
    const row = check(await this.db.from('players').select('*').eq('id', id).maybeSingle());
    return row ? toPlayer(row) : null;
  }

  async putPlayer(id: string, p: StoredPlayer): Promise<void> {
    check(await this.db.from('players').upsert({
      id, cg_user_id: id.startsWith('cg-') ? id.slice(3) : null, display_name: p.profile.name, profile: p.profile,
      shop_level: p.profile.shopLevel, offline_income_enabled: p.profile.offlineIncomeEnabled,
      last_saved_at: p.lastSavedAt, last_income_tick: p.lastIncomeTick, last_seen: p.lastSeen, created_at: p.createdAt,
      protected_until: p.protectedUntil, save_times: p.saveTimes,
    }));
  }

  async deletePlayer(id: string): Promise<void> { check(await this.db.from('players').delete().eq('id', id)); }

  async raidCandidates(minLevel: number, maxLevel: number, now: number, limit: number): Promise<[string, StoredPlayer][]> {
    const rows = check(await this.db.from('players').select('*')
      .eq('offline_income_enabled', true).gte('shop_level', minLevel).lte('shop_level', maxLevel).lte('protected_until', now)
      .order('last_seen', { ascending: true }).limit(limit)) as any[];
    return rows.map((r) => [r.id, toPlayer(r)]);
  }

  async addRobbery(r: StoredRobbery): Promise<void> {
    check(await this.db.from('robberies').insert({ id: r.id, owner_id: r.ownerId, robber_ids: r.robberIds, robber_names: r.robberNames, amount: r.amount, created_at: r.at, seen_by_owner: r.seen }));
  }

  async unseenRobberies(ownerId: string): Promise<StoredRobbery[]> {
    const rows = check(await this.db.from('robberies').select('*').eq('owner_id', ownerId).eq('seen_by_owner', false).order('created_at').limit(50)) as any[];
    return rows.map((r) => ({ id: r.id, ownerId: r.owner_id, robberIds: r.robber_ids, robberNames: r.robber_names, amount: Number(r.amount), at: Number(r.created_at), seen: false }));
  }

  async markRobberiesSeen(ownerId: string, ids: string[]): Promise<void> {
    if (ids.length) check(await this.db.from('robberies').update({ seen_by_owner: true }).eq('owner_id', ownerId).in('id', ids));
  }

  async lastRaid(robberId: string, ownerId: string): Promise<number> {
    const row = check(await this.db.from('raid_history').select('at').eq('robber_id', robberId).eq('owner_id', ownerId).maybeSingle()) as any;
    return row ? Number(row.at) : 0;
  }

  async setLastRaid(robberId: string, ownerId: string, at: number): Promise<void> {
    check(await this.db.from('raid_history').upsert({ robber_id: robberId, owner_id: ownerId, at }));
  }

  async addEvent(e: { accountId: string; name: string; at: number; props?: Record<string, unknown> }): Promise<void> {
    check(await this.db.from('events').insert({ account_id: e.accountId, name: e.name, props: e.props ?? null, at: e.at }));
  }
}
