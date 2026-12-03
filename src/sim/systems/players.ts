import { CHARACTER } from '../../content/tuning';
import { VEHICLE_RULES, VEHICLES } from '../../content/vehicles';
import type { Sim } from '../Sim';
import { BTN, EMPTY_INPUT, type PlayerState } from '../types';
import { stepCharacter } from './movement';

export const pressed = (p: PlayerState, buttons: number, bit: number): boolean => (buttons & bit) !== 0 && (p.lastButtons & bit) === 0;

/** Character movement, vehicle enter/exit, respawn. */
export function stepMovementAll(sim: Sim, dt: number): void {
  for (const p of sim.players.values()) {
    const input = sim.inputs.get(p.id) ?? EMPTY_INPUT;
    p.aimYaw = input.aimYaw;
    p.aimPitch = input.aimPitch;
    if (!p.alive) {
      if (sim.time >= p.respawnAt) respawn(sim, p);
      continue;
    }
    if (pressed(p, input.buttons, BTN.interact)) {
      if (p.vehicle !== null) sim.exitVehicle(p);
      else tryEnterVehicle(sim, p);
    }
    if (p.vehicle !== null) continue; // vehicles system moves seated players
    const speedMul = p.bag > 0 ? CHARACTER.carryBagSpeedMul : 1;
    const { jumped } = stepCharacter(p, input, dt, sim.world, { speedMul });
    if (jumped) sim.emit({ type: 'jump', player: p.id });
    if (p.y < -10) sim.kill(p, null, 'fall');
  }
}

function tryEnterVehicle(sim: Sim, p: PlayerState): void {
  let best: { id: number; d: number } | null = null;
  for (const v of sim.vehicles.values()) {
    if (v.wreckedAt > 0) continue;
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    const reach = VEHICLE_RULES.enterRadius + VEHICLES[v.kind].length / 2;
    if (d > reach || (best && d >= best.d)) continue;
    // Only enter empty cars or cars driven by your own duo.
    const occupants = v.seats.filter((s): s is number => s !== null).map((s) => sim.players.get(s));
    if (occupants.some((o) => o && o.duo !== p.duo)) continue;
    if (v.owner !== null && v.owner !== p.id && occupants.length === 0) {
      const owner = sim.players.get(v.owner);
      if (owner && owner.duo !== p.duo) continue; // no car-jacking of player cars in the MVP
    }
    best = { id: v.id, d };
  }
  if (!best) return;
  const v = sim.vehicles.get(best.id);
  if (!v) return;
  // Fixed seat order: driver first.
  const seat = v.seats.findIndex((s) => s === null);
  if (seat < 0) return;
  v.seats[seat] = p.id;
  p.vehicle = v.id;
  p.seat = seat;
  p.vx = p.vy = p.vz = 0;
  sim.emit({ type: 'enterVehicle', player: p.id, vehicle: v.id, seat });
}

export function respawn(sim: Sim, p: PlayerState): void {
  const spawns = sim.world.map.hospitalSpawns;
  const s = spawns[p.id % spawns.length] ?? { x: -60, z: 10 };
  p.x = p.px = s.x; p.z = p.pz = s.z; p.y = p.py = 0;
  p.vx = p.vy = p.vz = 0;
  p.health = CHARACTER.maxHealth;
  p.alive = true;
  p.yaw = 0;
  p.spawnProtectUntil = sim.time + CHARACTER.spawnProtectSeconds;
  // Never leave a player without pistol ammo after a respawn.
  if ((p.ammo.pistol ?? 0) + (p.mag.pistol ?? 0) < 24) p.ammo.pistol = 24;
  sim.refillMag(p, 'pistol');
  sim.emit({ type: 'respawn', player: p.id });
}
