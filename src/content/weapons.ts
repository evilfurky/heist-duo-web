/**
 * Non-premium guns from the Roblox gun shop (§1.1). Stats are hitscan.
 * SOURCE: PLACEHOLDER until the gun pack scripts are read (stats only, no assets reused).
 */
export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'rifle';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  price: number;
  damage: number;
  /** Shots per second. */
  fireRate: number;
  range: number;
  /** Spread cone half-angle in radians. */
  spread: number;
  pellets: number;
  magSize: number;
  reloadSeconds: number;
  /** Ammo bought per refill and its price. */
  ammoPack: number;
  ammoPrice: number;
  automatic: boolean;
  modelId: string;
  sfxId: string;
  headshotMultiplier: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: { id: 'pistol', name: 'Pistol', price: 0, damage: 20, fireRate: 4, range: 70, spread: 0.012, pellets: 1, magSize: 12, reloadSeconds: 1.2, ammoPack: 48, ammoPrice: 40, automatic: false, modelId: 'weapon.pistol', sfxId: 'sfx.gunshot.pistol', headshotMultiplier: 1.5 },
  smg: { id: 'smg', name: 'SMG', price: 1800, damage: 12, fireRate: 11, range: 55, spread: 0.035, pellets: 1, magSize: 30, reloadSeconds: 1.6, ammoPack: 120, ammoPrice: 90, automatic: true, modelId: 'weapon.smg', sfxId: 'sfx.gunshot.smg', headshotMultiplier: 1.4 },
  shotgun: { id: 'shotgun', name: 'Shotgun', price: 3500, damage: 11, fireRate: 1.2, range: 28, spread: 0.09, pellets: 8, magSize: 6, reloadSeconds: 2.2, ammoPack: 30, ammoPrice: 110, automatic: false, modelId: 'weapon.shotgun', sfxId: 'sfx.gunshot.shotgun', headshotMultiplier: 1.2 },
  rifle: { id: 'rifle', name: 'Rifle', price: 7000, damage: 26, fireRate: 6, range: 110, spread: 0.015, pellets: 1, magSize: 25, reloadSeconds: 1.9, ammoPack: 100, ammoPrice: 160, automatic: true, modelId: 'weapon.rifle', sfxId: 'sfx.gunshot.rifle', headshotMultiplier: 1.6 },
};

export const WEAPON_ORDER: readonly WeaponId[] = ['pistol', 'smg', 'shotgun', 'rifle'];
export const STARTING_WEAPONS: readonly WeaponId[] = ['pistol'];
export const STARTING_AMMO: Partial<Record<WeaponId, number>> = { pistol: 48 };

/**
 * Shared combat feel. PLACEHOLDER tuning until the Roblox gun scripts are read.
 * Spread multipliers stack on each weapon's base spread.
 */
export const COMBAT = {
  /** Spread multiplier while moving at walk speed or faster (scaled by speed below that). */
  moveSpreadMul: 1.8,
  /** Spread multiplier while in the air. */
  airSpreadMul: 2.6,
  /** Spread multiplier while holding aim (right mouse). */
  aimSpreadMul: 0.55,
  /** Health regenerates after this many seconds without taking damage... */
  regenDelay: 6,
  /** ...at this many HP per second. */
  regenPerSecond: 10,
} as const;
