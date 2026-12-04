import type { BusinessTypeId } from '../content/businessTypes';
import type { VehicleId } from '../content/vehicles';
import type { WeaponId } from '../content/weapons';
import type { Command, InputFrame, PlayerProfile, QuestState, SimEvent } from '../sim/types';

export const PROTOCOL_VERSION = 2;

/** Public, per-player data everyone receives. Positions quantized to centimetres. */
export interface NetPlayer {
  id: number; name: string; duo: number; bot: boolean;
  x: number; y: number; z: number; yaw: number; aimYaw: number; aimPitch: number;
  hp: number; alive: boolean; veh: number; seat: number;
  weapon: WeaponId | null; bag: number; reloading: boolean; protected: boolean; moving: number;
  shopId: number; kills: number; deaths: number;
}

export interface NetVehicle { id: number; kind: VehicleId; owner: number; x: number; z: number; yaw: number; speed: number; slip: number; steer: number; hp: number; wrecked: boolean; seats: number[] }

export interface NetShop {
  id: number; lotId: string; owner: number; ownerName: string; ownerDuo: number; offline: boolean;
  level: number; business: BusinessTypeId; vault: number; rob: number; robber: number; cooldown: number;
}

/** Private data only the owning client receives. */
export interface NetSelf {
  id: number; cash: number; bank: number; bag: number;
  weapons: WeaponId[]; ammo: Partial<Record<WeaponId, number>>; mag: Partial<Record<WeaponId, number>>; equipped: number;
  ownedVehicles: VehicleId[]; activeVehicle: number; quests: QuestState[];
  h2h: Record<number, [number, number]>; robH2h: Record<number, [number, number]>;
  offlineIncome: boolean; incomeBoostUntil: number; respawnAt: number; ackSeq: number; tutorialStep: number;
  vx: number; vy: number; vz: number; onGround: boolean;
}

export interface Snapshot {
  tick: number;
  time: number;
  players: NetPlayer[];
  vehicles: NetVehicle[];
  shops: NetShop[];
  bags: { id: number; x: number; z: number; amount: number }[];
  duos: { id: number; name: string; color: number; members: number[] }[];
  self: NetSelf | null;
}

export type ClientMessage =
  | { t: 'hello'; v: number; accountId: string; name: string; profile: PlayerProfile | null; preferDuo?: number }
  | { t: 'input'; f: InputFrame }
  | { t: 'cmd'; c: Command }
  | { t: 'bye' };

export type HostMessage =
  | { t: 'welcome'; v: number; playerId: number; roomId: string }
  | { t: 'snap'; s: Snapshot }
  | { t: 'events'; e: SimEvent[] }
  | { t: 'reject'; reason: string }
  | { t: 'end'; reason: string };

export const q = (v: number): number => Math.round(v * 100) / 100;
export const qa = (v: number): number => Math.round(v * 1000) / 1000;
