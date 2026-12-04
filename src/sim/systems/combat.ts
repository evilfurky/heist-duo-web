import { ECONOMY } from '../../content/economy';
import { CHARACTER } from '../../content/tuning';
import { VEHICLES } from '../../content/vehicles';
import { COMBAT, WEAPONS, type WeaponId } from '../../content/weapons';
import type { Sim } from '../Sim';
import { BTN, EMPTY_INPUT, type PlayerState, type VehicleState } from '../types';
import { rayBox } from '../world';
import { pressed } from './players';
import { damageVehicle } from './vehicles';

const HEAD_FROM_TOP = 0.35;

export function eyePosition(p: PlayerState): [number, number, number] {
  return [p.x, p.y + CHARACTER.eyeHeight, p.z];
}

export function aimDirection(yaw: number, pitch: number): [number, number, number] {
  const c = Math.cos(pitch);
  return [Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c];
}

/** Firing, reloading and weapon switching. Hitscan with spread; friendly fire is off. */
export function stepCombat(sim: Sim, dt: number): void {
  for (const p of sim.players.values()) {
    if (!p.alive) continue;
    if (p.health < CHARACTER.maxHealth && sim.time - p.lastHurtAt >= COMBAT.regenDelay) {
      p.health = Math.min(CHARACTER.maxHealth, p.health + COMBAT.regenPerSecond * dt);
    }
    const input = sim.inputs.get(p.id) ?? EMPTY_INPUT;
    if (p.vehicle !== null && p.seat === 0) continue; // drivers cannot shoot
    const weaponId = p.weapons[p.equipped];
    if (!weaponId) continue;
    const w = WEAPONS[weaponId];
    if (p.reloadUntil > 0 && sim.time >= p.reloadUntil) {
      p.reloadUntil = 0;
      sim.refillMag(p, weaponId);
    }
    const wantsReload = pressed(p, input.buttons, BTN.reload) || ((p.mag[weaponId] ?? 0) === 0 && (p.ammo[weaponId] ?? 0) > 0 && (input.buttons & BTN.fire) !== 0);
    if (wantsReload && p.reloadUntil === 0 && (p.mag[weaponId] ?? 0) < w.magSize && (p.ammo[weaponId] ?? 0) > 0) {
      p.reloadUntil = sim.time + w.reloadSeconds;
      sim.emit({ type: 'reload', player: p.id });
      continue;
    }
    const trigger = w.automatic ? (input.buttons & BTN.fire) !== 0 : pressed(p, input.buttons, BTN.fire);
    if (!trigger || p.reloadUntil > 0 || sim.time < p.nextFireAt || sim.time < p.spawnProtectUntil) continue;
    if ((p.mag[weaponId] ?? 0) <= 0) continue;
    p.mag[weaponId] = (p.mag[weaponId] ?? 0) - 1;
    p.nextFireAt = sim.time + 1 / w.fireRate;
    fire(sim, p, weaponId, spreadFor(p, weaponId, input.buttons));
  }
}

/** Current spread cone for a shooter: wider when moving or airborne, tighter when aiming. */
export function spreadFor(p: PlayerState, weaponId: WeaponId, buttons: number): number {
  let s = WEAPONS[weaponId].spread;
  if (p.vehicle === null) {
    const speed = Math.hypot(p.vx, p.vz);
    s *= 1 + (COMBAT.moveSpreadMul - 1) * Math.min(1, speed / CHARACTER.walkSpeed);
    if (!p.onGround) s *= COMBAT.airSpreadMul;
  }
  if ((buttons & BTN.aim) !== 0) s *= COMBAT.aimSpreadMul;
  return s;
}

function fire(sim: Sim, shooter: PlayerState, weaponId: WeaponId, spread: number): void {
  const w = WEAPONS[weaponId];
  const [ox, oy, oz] = eyePosition(shooter);
  for (let i = 0; i < w.pellets; i++) {
    const yaw = shooter.aimYaw + (sim.rng.next() - 0.5) * 2 * spread;
    const pitch = shooter.aimPitch + (sim.rng.next() - 0.5) * 2 * spread;
    const [dx, dy, dz] = aimDirection(yaw, pitch);
    let best = sim.world.raycast(ox, oy, oz, dx, dy, dz, w.range);
    let target: PlayerState | null = null;
    let targetVehicle: VehicleState | null = null;
    let head = false;
    for (const t of sim.players.values()) {
      if (t.id === shooter.id || !t.alive || t.duo === shooter.duo) continue;
      const r = CHARACTER.radius + 0.1;
      const dist = rayBox(ox, oy, oz, dx, dy, dz, t.x - r, t.y, t.z - r, t.x + r, t.y + CHARACTER.height, t.z + r);
      if (dist >= 0 && dist < best) {
        best = dist; target = t; targetVehicle = null;
        head = oy + dy * dist > t.y + CHARACTER.height - HEAD_FROM_TOP;
      }
    }
    for (const v of sim.vehicles.values()) {
      if (v.wreckedAt > 0 || v.seats.includes(shooter.id)) continue;
      const d = rayVehicle(ox, oy, oz, dx, dy, dz, v);
      if (d >= 0 && d < best) { best = d; targetVehicle = v; target = null; }
    }
    const end = Number.isFinite(best) ? best : w.range;
    sim.emit({ type: 'shot', shooter: shooter.id, weapon: weaponId, fx: ox, fy: oy - 0.25, fz: oz, tx: ox + dx * end, ty: oy + dy * end, tz: oz + dz * end, hit: !!target || !!targetVehicle });
    if (target) {
      const dmg = w.damage * (head ? w.headshotMultiplier : 1);
      applyDamage(sim, target, shooter, dmg, head, weaponId);
    } else if (targetVehicle) {
      const ownerDuo = targetVehicle.owner !== null ? sim.players.get(targetVehicle.owner)?.duo : undefined;
      if (ownerDuo !== shooter.duo) damageVehicle(sim, targetVehicle, w.damage * 0.5);
    }
  }
}

function rayVehicle(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, v: VehicleState): number {
  const def = VEHICLES[v.kind];
  // Transform ray into the vehicle's local frame (rotation about Y by -yaw).
  const c = Math.cos(-v.yaw), s = Math.sin(-v.yaw);
  const lx = ox - v.x, lz = oz - v.z;
  const rox = lx * c + lz * s, roz = -lx * s + lz * c;
  const rdx = dx * c + dz * s, rdz = -dx * s + dz * c;
  return rayBox(rox, oy, roz, rdx, dy, rdz, -def.width / 2, 0, -def.length / 2, def.width / 2, def.height, def.length / 2);
}

export function applyDamage(sim: Sim, target: PlayerState, attacker: PlayerState, amount: number, headshot: boolean, weapon: WeaponId): void {
  if (sim.time < target.spawnProtectUntil) return;
  target.lastHurtAt = sim.time;
  target.lastHurtBy = attacker.id;
  // Passengers take reduced damage inside a car.
  const dmg = target.vehicle !== null ? amount * 0.6 : amount;
  target.health -= dmg;
  sim.emit({ type: 'damage', target: target.id, attacker: attacker.id, amount: Math.round(dmg), headshot, x: target.x, y: target.y + CHARACTER.height + 0.2, z: target.z });
  if (target.health <= 0) killPlayer(sim, target, attacker, weapon);
}

export function killPlayer(sim: Sim, victim: PlayerState, killer: PlayerState | null, weapon: WeaponId | 'vehicle' | 'fall'): void {
  if (!victim.alive) return;
  if (victim.vehicle !== null) sim.exitVehicle(victim);
  victim.alive = false;
  victim.health = 0;
  victim.respawnAt = sim.time + CHARACTER.respawnSeconds;
  victim.deaths++;
  victim.reloadUntil = 0;
  if (victim.bag > 0) {
    sim.dropBag(victim.x, victim.z, victim.bag * ECONOMY.bagDropShare);
    sim.emit({ type: 'bagDrop', player: victim.id, amount: victim.bag });
    victim.bag = 0;
  }
  victim.cash = Math.floor(victim.cash * (1 - ECONOMY.deathCashLossShare));
  if (killer && killer.id !== victim.id) {
    killer.kills++;
    killer.cash += ECONOMY.killBounty;
    const k = (killer.h2h[victim.id] ??= [0, 0]);
    k[0]++;
    const v = (victim.h2h[killer.id] ??= [0, 0]);
    v[1]++;
  }
  sim.emit({ type: 'kill', killer: killer?.id ?? victim.id, victim: victim.id, weapon });
}
