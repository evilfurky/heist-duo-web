/**
 * Shop Level 1-10. incomePerMinute is paid into the shop vault; the owner collects at the shop.
 * SOURCE: PLACEHOLDER (curve shaped for ~10 h to L10; see balance report).
 */
export interface ShopLevelDef {
  level: number;
  upgradeCost: number; // cost to reach this level from the previous one
  incomePerMinute: number;
  vaultCap: number;
  /** Multiplies robbery time; higher = harder to rob. */
  securityMultiplier: number;
  modelId: string;
}

export const SHOP_LEVELS: readonly ShopLevelDef[] = [
  { level: 1, upgradeCost: 0, incomePerMinute: 40, vaultCap: 600, securityMultiplier: 1.0, modelId: 'shop.l1' },
  { level: 2, upgradeCost: 1500, incomePerMinute: 70, vaultCap: 1200, securityMultiplier: 1.1, modelId: 'shop.l2' },
  { level: 3, upgradeCost: 4000, incomePerMinute: 120, vaultCap: 2200, securityMultiplier: 1.2, modelId: 'shop.l3' },
  { level: 4, upgradeCost: 9000, incomePerMinute: 190, vaultCap: 3800, securityMultiplier: 1.3, modelId: 'shop.l4' },
  { level: 5, upgradeCost: 18000, incomePerMinute: 290, vaultCap: 6000, securityMultiplier: 1.4, modelId: 'shop.l5' },
  { level: 6, upgradeCost: 32000, incomePerMinute: 420, vaultCap: 9000, securityMultiplier: 1.5, modelId: 'shop.l6' },
  { level: 7, upgradeCost: 52000, incomePerMinute: 590, vaultCap: 13000, securityMultiplier: 1.6, modelId: 'shop.l7' },
  { level: 8, upgradeCost: 80000, incomePerMinute: 800, vaultCap: 18000, securityMultiplier: 1.75, modelId: 'shop.l8' },
  { level: 9, upgradeCost: 120000, incomePerMinute: 1060, vaultCap: 25000, securityMultiplier: 1.9, modelId: 'shop.l9' },
  { level: 10, upgradeCost: 175000, incomePerMinute: 1400, vaultCap: 34000, securityMultiplier: 2.1, modelId: 'shop.l10' },
];

export const MAX_SHOP_LEVEL = SHOP_LEVELS.length;

export function shopLevel(level: number): ShopLevelDef {
  const def = SHOP_LEVELS[Math.max(1, Math.min(MAX_SHOP_LEVEL, level)) - 1];
  if (!def) throw new Error(`Unknown shop level ${level}`);
  return def;
}
