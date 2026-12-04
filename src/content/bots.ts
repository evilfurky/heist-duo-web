/** Bot duos and bot shops (§1.1, P6). SOURCE: PLACEHOLDER behaviour tuning. */
export const BOT_NAMES: readonly string[] = [
  'Rook', 'Viper', 'Maple', 'Jinx', 'Bolt', 'Nova', 'Ziggy', 'Pixel', 'Moss', 'Echo', 'Fizz', 'Dash',
  'Koda', 'Rusty', 'Juno', 'Blaze', 'Taco', 'Lumen', 'Pepper', 'Sly', 'Nugget', 'Orbit', 'Gizmo', 'Rivet',
];

export const BOT_RULES = {
  /** Seconds between bot decisions. */
  thinkInterval: 0.5,
  /** Distance at which bots notice and engage enemies. */
  aggroRange: 28,
  /** Unprovoked bots only shoot enemies this close. */
  closeAggroRange: 5,
  /** Bots guard the area around their own shop even when nobody is robbing it. */
  lotGuardRange: 12,
  /** A bot on its way to rob only starts fights once it is this close to the target shop. */
  robSceneRange: 22,
  /** Bots chase enemies carrying a money bag within this distance. */
  bagChaseRange: 20,
  /** A bot following a human partner runs to their car and rides along when it is this close. */
  rideAlongRange: 25,
  /** Bots will defend their own shop if an enemy is within this distance of it. */
  defendRange: 30,
  /** Aim error in radians, scaled down by difficulty. */
  aimError: 0.09,
  reactionSeconds: 0.45,
  /** How long bots idle (shopping, standing at their shop) between robberies. */
  idleMin: 6,
  idleMax: 18,
  /** Bots upgrade their shop when bank balance exceeds cost by this factor. */
  upgradeReserve: 1.1,
  /** Bot duos start at a level near the human players. */
  levelSpread: 1,
  /** Bots prefer driving when the target is further than this. */
  driveDistance: 70,
  /** Arrival tolerance for waypoints. */
  waypointRadius: 3,
  difficulty: 0.55,
} as const;

export const ROOM_RULES = {
  duosPerRoom: 4,
  playersPerDuo: 2,
  /** Extra offline/bot shops placed on free lots. */
  extraShopLots: 4,
} as const;
