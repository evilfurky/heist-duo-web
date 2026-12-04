/**
 * Non-premium cars (§1.1). Arcade model: speed along heading plus steering.
 * SOURCE: PLACEHOLDER until the car pack scripts are read (stats only).
 */
export type VehicleId = 'sedan' | 'pickup' | 'sports' | 'van';

export interface VehicleDef {
  id: VehicleId;
  name: string;
  price: number;
  maxSpeed: number;
  reverseSpeed: number;
  accel: number;
  brake: number;
  drag: number;
  /** Max steering rate in rad/s at low speed. */
  turnRate: number;
  seats: number;
  length: number;
  width: number;
  height: number;
  maxHealth: number;
  modelId: string;
  color: number;
}

export const VEHICLES: Record<VehicleId, VehicleDef> = {
  sedan: { id: 'sedan', name: 'Sedan', price: 0, maxSpeed: 30, reverseSpeed: 9, accel: 13, brake: 28, drag: 0.35, turnRate: 2.1, seats: 4, length: 4.4, width: 1.9, height: 1.5, maxHealth: 300, modelId: 'vehicle.sedan', color: 0x2f6fd6 },
  pickup: { id: 'pickup', name: 'Pickup', price: 6000, maxSpeed: 31, reverseSpeed: 9, accel: 12, brake: 26, drag: 0.35, turnRate: 1.9, seats: 2, length: 5, width: 2.1, height: 1.8, maxHealth: 450, modelId: 'vehicle.pickup', color: 0xd9822b },
  sports: { id: 'sports', name: 'Sports Car', price: 25000, maxSpeed: 44, reverseSpeed: 10, accel: 20, brake: 34, drag: 0.3, turnRate: 2.3, seats: 2, length: 4.3, width: 1.95, height: 1.2, maxHealth: 250, modelId: 'vehicle.sports', color: 0xd63a3a },
  van: { id: 'van', name: 'Van', price: 12000, maxSpeed: 27, reverseSpeed: 8, accel: 10, brake: 24, drag: 0.4, turnRate: 1.7, seats: 4, length: 5.2, width: 2.2, height: 2.3, maxHealth: 550, modelId: 'vehicle.van', color: 0xe8e8e8 },
};

export const VEHICLE_ORDER: readonly VehicleId[] = ['sedan', 'pickup', 'van', 'sports'];
export const STARTING_VEHICLES: readonly VehicleId[] = ['sedan'];

export const VEHICLE_RULES = {
  enterRadius: 3.2,
  /** Damage dealt to a character hit at full speed. */
  ramDamagePerMps: 3,
  ramMinSpeed: 7,
  collisionRestitution: 0.25,
  /** Sideways tyre grip (per second). High = planted; the handbrake swaps in driftGrip to slide. */
  tyreGrip: 9,
  driftGrip: 1.4,
  /** Handbrake (Space while driving): extra turn rate and a gentle slowdown. */
  handbrakeTurnBoost: 1.5,
  handbrakeDrag: 0.45,
  exitOffset: 1.6,
  callCarDistance: 6,
  respawnSeconds: 20,
  wreckDespawnSeconds: 8,
} as const;
