/**
 * Economy. Every currency number lives here (§6). Validated by the headless balance sim (P6).
 * Target: a new player reaches Shop Level 10 after ~10 h of play (Roblox target was ~16 h).
 * SOURCE: PLACEHOLDER values until the Roblox economy scripts are extracted (P1).
 */
export const ECONOMY = {
  startingCash: 250,
  startingBank: 0,
  /** Base share of the target shop's vault stolen per robbery. */
  robVaultShare: 0.35,
  /** Minimum loot per robbery so even empty bot shops pay something. */
  robMinLoot: 60,
  /** Seconds standing in the register circle to finish a robbery, before shop security multiplier. */
  robBaseSeconds: 8,
  /** Progress decays at this rate per second when the robber leaves the circle. */
  robDecayPerSecond: 0.25,
  /** Re-robbing the same shop inside this window gives no quest credit (Roblox rule). */
  reRobQuestCooldownSeconds: 300,
  /** Async raid: skip shops this player robbed inside this window. */
  reRobTargetCooldownSeconds: 300,
  /** A shop cannot be robbed again for this long after being robbed (per shop). */
  shopRobbedCooldownSeconds: 90,
  /** Cash dropped when a bag carrier dies, as a share of the bag. Dropped bags can be picked up. */
  bagDropShare: 1,
  bagPickupRadius: 1.6,
  bankDepositRadius: 7,
  /** Share of carried cash lost on death (cash not yet deposited). */
  deathCashLossShare: 0.1,
  /** Killing an enemy pays this bounty. */
  killBounty: 40,
  /** Offline income cap in hours (Roblox cap placeholder). */
  offlineIncomeCapHours: 8,
  /** Offline income runs at this share of online income. */
  offlineIncomeRate: 0.5,
  /** New shop owners are protected from async raids for this long. */
  newPlayerProtectionSeconds: 1800,
  /** After being robbed offline, the shop is protected for this long. */
  offlineRobProtectionSeconds: 1200,
  /** Plausibility cap used by the backend validator (cash per minute from all sources). */
  maxPlausibleCashPerMinute: 60000,
  /** Rate limit for currency requests per player per minute. */
  maxCurrencyRequestsPerMinute: 120,
  callCarCost: 150,
  /** Cash moved from bank to wallet per withdraw key press. */
  withdrawStep: 1000,
  bankWithdrawRadius: 9,
  /** Purchases at the gun shop / vehicle shop pads must happen within this distance. */
  shopPadRadius: 6,
  ammoRefillDiscount: 1,
} as const;
