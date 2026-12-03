import { ECONOMY } from '../content/economy';
import { MAX_SHOP_LEVEL, shopLevel } from '../content/shopLevels';
import type { PlayerProfile } from '../sim/types';

/**
 * Server-side validation rules (§4.2, §5.3). LocalMockBackend runs them in the browser;
 * the Supabase Edge Functions port the same logic. Clients never write currency directly.
 */
export interface StoredPlayer {
  profile: PlayerProfile;
  lastSavedAt: number; // ms
  lastIncomeTick: number; // ms
  lastSeen: number; // ms
  createdAt: number; // ms
  protectedUntil: number; // ms
  saveTimes: number[]; // ms, for rate limiting
}

export type ValidationResult = { ok: true; profile: PlayerProfile } | { ok: false; reason: string; profile: PlayerProfile };

/** Accepts a save if the money gained since the last save is plausible for the elapsed time. */
export function validateSave(prev: StoredPlayer, next: PlayerProfile, nowMs: number): ValidationResult {
  const recent = prev.saveTimes.filter((t) => nowMs - t < 60_000);
  if (recent.length >= ECONOMY.maxCurrencyRequestsPerMinute) return { ok: false, reason: 'rate-limited', profile: prev.profile };
  if (next.shopLevel < 1 || next.shopLevel > MAX_SHOP_LEVEL) return { ok: false, reason: 'bad-level', profile: prev.profile };
  if (next.shopLevel > prev.profile.shopLevel + 1) return { ok: false, reason: 'level-skip', profile: prev.profile };
  if ([next.cash, next.bank, next.vault].some((v) => !Number.isFinite(v) || v < 0)) return { ok: false, reason: 'negative', profile: prev.profile };
  const before = netWorth(prev.profile);
  const after = netWorth(next);
  const minutes = Math.max(0.25, (nowMs - prev.lastSavedAt) / 60_000);
  const allowed = ECONOMY.maxPlausibleCashPerMinute * minutes;
  if (after - before > allowed) return { ok: false, reason: 'implausible-income', profile: prev.profile };
  if (next.vault > shopLevel(next.shopLevel).vaultCap + 1) return { ok: false, reason: 'vault-cap', profile: prev.profile };
  return { ok: true, profile: next };
}

/** Everything the player owns, counting spent upgrade money so upgrades are not "losses". */
export function netWorth(p: PlayerProfile): number {
  let upgrades = 0;
  for (let l = 2; l <= p.shopLevel; l++) upgrades += shopLevel(l).upgradeCost;
  return p.cash + p.bank + p.vault + upgrades;
}

/** Offline income at login: last_income_tick x rate, capped (§5.3). */
export function offlineIncome(p: PlayerProfile, lastIncomeTick: number, nowMs: number, incomeMultiplier: number): number {
  if (!p.offlineIncomeEnabled) return 0;
  const hours = Math.min(ECONOMY.offlineIncomeCapHours, Math.max(0, (nowMs - lastIncomeTick) / 3_600_000));
  const perMinute = shopLevel(p.shopLevel).incomePerMinute * incomeMultiplier * ECONOMY.offlineIncomeRate;
  const income = Math.floor(perMinute * 60 * hours);
  return Math.min(income, Math.max(0, shopLevel(p.shopLevel).vaultCap * 4 - p.vault));
}

/** Async raid amount: capped by the target shop's stored vault (§4.2). */
export function raidAmount(vault: number, requested: number): number {
  return Math.max(0, Math.min(Math.floor(vault), Math.floor(requested), Math.floor(vault * ECONOMY.robVaultShare) + ECONOMY.robMinLoot));
}
