import type { BusinessTypeId } from '../content/businessTypes';
import type { VehicleId } from '../content/vehicles';
import type { WeaponId } from '../content/weapons';

export type PlayerId = number;
export type DuoId = number;
export type VehicleEntityId = number;
export type ShopId = number;

/** Bit flags for held buttons in an input frame. */
export const BTN = {
  sprint: 1,
  jump: 2,
  fire: 4,
  reload: 8,
  interact: 16,
  withdraw: 32,
  aim: 64,
} as const;

/** One input sample sent by a client every input tick. */
export interface InputFrame {
  seq: number;
  /** Move axes in camera space (-1..1). When driving: forward = throttle, right = steer. */
  forward: number;
  right: number;
  /** Camera yaw/pitch; movement and aiming are relative to it. */
  yaw: number;
  pitch: number;
  /** Aim direction from the character's eye towards the crosshair target. */
  aimYaw: number;
  aimPitch: number;
  buttons: number;
}

export const EMPTY_INPUT: InputFrame = { seq: 0, forward: 0, right: 0, yaw: 0, pitch: 0, aimYaw: 0, aimPitch: 0, buttons: 0 };

/** Persistent progress for one account (saved through the Backend). */
export interface PlayerProfile {
  accountId: string;
  name: string;
  cash: number;
  bank: number;
  shopLevel: number;
  business: BusinessTypeId;
  vault: number;
  weapons: WeaponId[];
  ammo: Partial<Record<WeaponId, number>>;
  ownedVehicles: VehicleId[];
  quests: QuestState[];
  offlineIncomeEnabled: boolean;
  kills: number;
  deaths: number;
  robberies: number;
  tutorialStep: number;
  playSeconds: number;
}

export interface QuestState {
  templateId: string;
  goal: number;
  progress: number;
  reward: number;
  text: string;
}

export interface PlayerState {
  id: PlayerId;
  /** Persistent identity (guest id, CrazyGames id, bot id). */
  accountId: string;
  name: string;
  duo: DuoId;
  isBot: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Previous tick position for render interpolation. */
  px: number; py: number; pz: number; pyaw: number;
  yaw: number;
  aimYaw: number;
  aimPitch: number;
  onGround: boolean;
  health: number;
  alive: boolean;
  respawnAt: number;
  /** No damage taken (and no firing) until this time after a respawn. */
  spawnProtectUntil: number;
  /** Last time this player was damaged by an enemy, and by whom (bots retaliate). */
  lastHurtAt: number;
  lastHurtBy: PlayerId | null;
  /** Wallet cash. */
  cash: number;
  bank: number;
  /** Cash in the money bag (robbery loot not yet deposited). */
  bag: number;
  weapons: WeaponId[];
  ammo: Partial<Record<WeaponId, number>>;
  mag: Partial<Record<WeaponId, number>>;
  equipped: number;
  nextFireAt: number;
  reloadUntil: number;
  vehicle: VehicleEntityId | null;
  seat: number;
  ownedVehicles: VehicleId[];
  activeVehicle: VehicleEntityId | null;
  shopId: ShopId;
  quests: QuestState[];
  /** Shop id -> sim time of this player's last robbery there (quest credit and target cooldown). */
  robHistory: Record<number, number>;
  kills: number;
  deaths: number;
  robberies: number;
  /** Head-to-head: other player id -> [my kills on them, their kills on me]. */
  h2h: Record<number, [number, number]>;
  robH2h: Record<number, [number, number]>;
  lastInputSeq: number;
  lastButtons: number;
  driveDistance: number;
  incomeBoostUntil: number;
  tutorialStep: number;
  connected: boolean;
}

export interface ShopState {
  id: ShopId;
  lotId: string;
  /** Owner player in this room, or null for an async (offline) shop. */
  owner: PlayerId | null;
  ownerAccountId: string;
  ownerName: string;
  ownerDuo: DuoId | null;
  offline: boolean;
  level: number;
  business: BusinessTypeId;
  vault: number;
  robProgress: number;
  robber: PlayerId | null;
  robbedUntil: number;
  offlineIncomeEnabled: boolean;
}

export interface VehicleState {
  id: VehicleEntityId;
  kind: VehicleId;
  owner: PlayerId | null;
  x: number; z: number; y: number;
  px: number; pz: number; pyaw: number;
  yaw: number;
  speed: number;
  /** Sideways speed (m/s, + = to the car's right). Non-zero while sliding or drifting. */
  slip: number;
  steer: number;
  seats: (PlayerId | null)[];
  health: number;
  wreckedAt: number;
}

export interface DroppedBag { id: number; x: number; z: number; amount: number; expiresAt: number }

export interface DuoState { id: DuoId; name: string; color: number; members: PlayerId[] }

export type SimEvent =
  | { type: 'shot'; shooter: PlayerId; weapon: WeaponId; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; hit: boolean }
  | { type: 'damage'; target: PlayerId; attacker: PlayerId; amount: number; headshot: boolean; x: number; y: number; z: number }
  | { type: 'kill'; killer: PlayerId; victim: PlayerId; weapon: WeaponId | 'vehicle' | 'fall' }
  | { type: 'respawn'; player: PlayerId }
  | { type: 'robStart'; robber: PlayerId; shop: ShopId }
  | { type: 'robbed'; robber: PlayerId; shop: ShopId; amount: number; owner: PlayerId | null; questCredit: boolean }
  | { type: 'deposit'; player: PlayerId; amount: number }
  | { type: 'withdraw'; player: PlayerId; amount: number }
  | { type: 'collect'; player: PlayerId; amount: number }
  | { type: 'upgrade'; player: PlayerId; shop: ShopId; level: number }
  | { type: 'business'; player: PlayerId; shop: ShopId; business: BusinessTypeId }
  | { type: 'quest'; player: PlayerId; text: string; reward: number }
  | { type: 'purchase'; player: PlayerId; item: string; cost: number }
  | { type: 'enterVehicle'; player: PlayerId; vehicle: VehicleEntityId; seat: number }
  | { type: 'exitVehicle'; player: PlayerId; vehicle: VehicleEntityId }
  | { type: 'bagDrop'; player: PlayerId; amount: number }
  | { type: 'bagPickup'; player: PlayerId; amount: number }
  | { type: 'reload'; player: PlayerId }
  | { type: 'jump'; player: PlayerId }
  | { type: 'ping'; player: PlayerId; kind: string; x: number; z: number }
  | { type: 'notice'; player: PlayerId; text: string };

/** Reliable commands (menus, purchases). Validated by the sim; currency changes also by the backend. */
export type Command =
  | { type: 'equip'; slot: number }
  | { type: 'buyWeapon'; weapon: WeaponId }
  | { type: 'buyAmmo'; weapon: WeaponId }
  | { type: 'buyVehicle'; vehicle: VehicleId }
  | { type: 'spawnVehicle'; vehicle: VehicleId; padId: string }
  | { type: 'callCar' }
  | { type: 'upgradeShop' }
  | { type: 'setBusiness'; business: BusinessTypeId }
  | { type: 'withdraw'; amount: number }
  | { type: 'toggleOfflineIncome' }
  | { type: 'ping'; kind: string }
  | { type: 'tutorial'; step: number }
  | { type: 'reward'; kind: 'incomeBoost' | 'respawn' };
