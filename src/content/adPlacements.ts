/** Every ad placement is a named constant (§6). Ads are disabled in the Basic launch. */
export const AD_PLACEMENTS = {
  rewardedRespawn: 'rewarded_respawn',
  rewardedIncomeBoost: 'rewarded_income_boost',
  rewardedProtectShop: 'rewarded_protect_shop',
  rewardedCallCar: 'rewarded_call_car',
  rewardedAmmoRefill: 'rewarded_ammo_refill',
  midgameAfterDeposit: 'midgame_after_deposit',
  midgameRespawn: 'midgame_respawn',
  midgameBetweenRounds: 'midgame_between_rounds',
} as const;

export type AdPlacement = (typeof AD_PLACEMENTS)[keyof typeof AD_PLACEMENTS];

export const FEATURE_FLAGS = {
  /** Basic launch: no ads. Flip in the Full launch. */
  adsEnabled: false,
  iapEnabled: false,
  freeTextChat: false,
} as const;

export const REWARDS = {
  incomeBoostMultiplier: 2,
  incomeBoostSeconds: 900,
  protectShopHours: 4,
} as const;
