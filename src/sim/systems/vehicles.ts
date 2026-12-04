import { WORLD } from '../../content/tuning';
import { VEHICLE_RULES, VEHICLES, type VehicleId } from '../../content/vehicles';
import { clamp } from '../math';
import type { Sim } from '../Sim';
import { BTN, EMPTY_INPUT, type PlayerId, type VehicleState } from '../types';

const tmp = { x: 0, z: 0, nx: 0, nz: 0 };

export function spawnVehicle(sim: Sim, kind: VehicleId, x: number, z: number, yaw: number, owner: PlayerId | null): VehicleState {
  const def = VEHICLES[kind];
  const v: VehicleState = {
    id: sim.newVehicleId(), kind, owner, x, z, y: 0, px: x, pz: z, pyaw: yaw, yaw, speed: 0, slip: 0, steer: 0,
    seats: new Array<PlayerId | null>(def.seats).fill(null), health: def.maxHealth, wreckedAt: 0,
  };
  sim.vehicles.set(v.id, v);
  return v;
}

/** Arcade car model: throttle/brake along the heading, speed-scaled steering, circle collisions. */
export function stepVehicles(sim: Sim, dt: number): void {
  for (const v of sim.vehicles.values()) {
    const def = VEHICLES[v.kind];
    if (v.wreckedAt > 0) {
      v.speed *= 0.9;
      if (sim.time - v.wreckedAt > VEHICLE_RULES.wreckDespawnSeconds) {
        sim.vehicles.delete(v.id);
        for (const p of sim.players.values()) if (p.activeVehicle === v.id) p.activeVehicle = null;
      }
      continue;
    }
    const driverId = v.seats[0];
    const driver = driverId !== null && driverId !== undefined ? sim.players.get(driverId) : undefined;
    const input = driver ? sim.inputs.get(driver.id) ?? EMPTY_INPUT : EMPTY_INPUT;
    const throttle = clamp(input.forward, -1, 1);
    const steer = clamp(input.right, -1, 1);

    if (throttle > 0) {
      v.speed += (v.speed < 0 ? def.brake : def.accel) * throttle * dt;
    } else if (throttle < 0) {
      v.speed += (v.speed > 0.5 ? -def.brake : -def.accel * 0.6) * -throttle * dt;
    } else {
      const coast = 5 * dt;
      v.speed = Math.abs(v.speed) <= coast ? 0 : v.speed - Math.sign(v.speed) * coast;
    }
    v.speed -= v.speed * def.drag * dt * (Math.abs(v.speed) / def.maxSpeed);
    v.speed = clamp(v.speed, -def.reverseSpeed, def.maxSpeed);

    const handbrake = (input.buttons & BTN.jump) !== 0 && driver !== undefined;
    if (handbrake) v.speed -= v.speed * VEHICLE_RULES.handbrakeDrag * dt;

    v.steer += (steer - v.steer) * Math.min(1, 10 * dt);
    const grip = clamp(Math.abs(v.speed) / 6, 0, 1) * (1 - 0.35 * clamp(Math.abs(v.speed) / def.maxSpeed, 0, 1));
    const turnBoost = handbrake ? VEHICLE_RULES.handbrakeTurnBoost : 1;
    // Steering right (positive) turns clockwise seen from above: yaw decreases (right = -X at yaw 0).
    const oldYaw = v.yaw;
    v.yaw -= v.steer * def.turnRate * grip * turnBoost * Math.sign(v.speed) * dt;

    // Keep the car's velocity through the turn, then re-split it along the new heading. The sideways
    // part bleeds off by tyre grip: high grip normally, low with the handbrake, which makes it drift.
    const vx = Math.sin(oldYaw) * v.speed - Math.cos(oldYaw) * v.slip;
    const vz = Math.cos(oldYaw) * v.speed + Math.sin(oldYaw) * v.slip;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = -fz, rz = fx;
    v.speed = vx * fx + vz * fz;
    v.slip = vx * rx + vz * rz;
    const lateralGrip = handbrake ? VEHICLE_RULES.driftGrip : VEHICLE_RULES.tyreGrip;
    v.slip *= Math.exp(-lateralGrip * dt);
    if (Math.abs(v.slip) < 0.01) v.slip = 0;

    const ox = v.x, oz = v.z;
    v.x += (fx * v.speed + rx * v.slip) * dt;
    v.z += (fz * v.speed + rz * v.slip) * dt;
    collideStatic(sim, v);
    const r = Math.hypot(v.x, v.z);
    if (r > WORLD.playableRadius) { v.x *= WORLD.playableRadius / r; v.z *= WORLD.playableRadius / r; v.speed *= 0.5; }
    if (driver) driver.driveDistance += Math.hypot(v.x - ox, v.z - oz);
  }
  collideVehicles(sim);
  ramCharacters(sim);
  // Seated players ride along.
  for (const v of sim.vehicles.values()) {
    v.seats.forEach((pid, i) => {
      if (pid === null) return;
      const p = sim.players.get(pid);
      if (!p) { v.seats[i] = null; return; }
      const side = i % 2 === 0 ? 1 : -1;
      const back = i < 2 ? 0.2 : -1.0;
      const rx = -Math.cos(v.yaw) * side * 0.45, rz = Math.sin(v.yaw) * side * 0.45;
      p.x = v.x + rx + Math.sin(v.yaw) * back;
      p.z = v.z + rz + Math.cos(v.yaw) * back;
      p.y = 0.3;
      p.yaw = v.yaw;
      p.vx = Math.sin(v.yaw) * v.speed; p.vz = Math.cos(v.yaw) * v.speed; p.vy = 0;
    });
  }
}

/** Two circles along the car's length approximate the body. */
function circles(v: VehicleState): [number, number, number][] {
  const def = VEHICLES[v.kind];
  const r = def.width / 2;
  const off = def.length / 2 - r;
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  return [[v.x + fx * off, v.z + fz * off, r], [v.x - fx * off, v.z - fz * off, r]];
}

function collideStatic(sim: Sim, v: VehicleState): void {
  const def = VEHICLES[v.kind];
  for (const [cx, cz, r] of circles(v)) {
    if (sim.world.resolveCircle(cx, cz, r, 0, def.height, tmp)) {
      v.x += tmp.x - cx;
      v.z += tmp.z - cz;
      const nl = Math.hypot(tmp.nx, tmp.nz) || 1;
      const into = (Math.sin(v.yaw) * tmp.nx + Math.cos(v.yaw) * tmp.nz) / nl * Math.sign(v.speed || 1);
      if (into < -0.5) {
        const impact = Math.abs(v.speed);
        v.speed = -v.speed * VEHICLE_RULES.collisionRestitution;
        v.slip *= 0.3;
        if (impact > 15) v.health -= (impact - 15) * 4;
      } else {
        v.speed *= 0.96;
        v.slip *= 0.6;
      }
    }
  }
  if (v.health <= 0 && v.wreckedAt === 0) wreck(sim, v);
}

function collideVehicles(sim: Sim): void {
  const list = [...sim.vehicles.values()];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (!a || !b) continue;
      if (Math.abs(a.x - b.x) > 8 || Math.abs(a.z - b.z) > 8) continue;
      for (const [ax, az, ar] of circles(a)) {
        for (const [bx, bz, br] of circles(b)) {
          const dx = bx - ax, dz = bz - az;
          const d = Math.hypot(dx, dz);
          const min = ar + br;
          if (d >= min || d < 1e-5) continue;
          const push = (min - d) / 2;
          const ux = dx / d, uz = dz / d;
          a.x -= ux * push; a.z -= uz * push;
          b.x += ux * push; b.z += uz * push;
          const avg = (a.speed + b.speed) / 2;
          a.speed = avg * 0.7; b.speed = avg * 0.7;
        }
      }
    }
  }
}

function ramCharacters(sim: Sim): void {
  for (const v of sim.vehicles.values()) {
    const def = VEHICLES[v.kind];
    const driverId = v.seats[0] ?? null;
    const driver = driverId !== null ? sim.players.get(driverId) : undefined;
    for (const p of sim.players.values()) {
      if (!p.alive || p.vehicle !== null) continue;
      if (Math.abs(p.x - v.x) > def.length || Math.abs(p.z - v.z) > def.length) continue;
      for (const [cx, cz, r] of circles(v)) {
        const dx = p.x - cx, dz = p.z - cz;
        const d = Math.hypot(dx, dz);
        const min = r + 0.45;
        if (d >= min || p.y > def.height) continue;
        const ux = d > 1e-5 ? dx / d : 1, uz = d > 1e-5 ? dz / d : 0;
        p.x = cx + ux * min; p.z = cz + uz * min;
        const speed = Math.abs(v.speed);
        if (speed > VEHICLE_RULES.ramMinSpeed && driver && driver.duo !== p.duo && sim.time >= p.spawnProtectUntil) {
          const dmg = speed * VEHICLE_RULES.ramDamagePerMps;
          p.vx = ux * speed * 0.6; p.vz = uz * speed * 0.6; p.vy = 5; p.onGround = false;
          p.health -= dmg;
          sim.emit({ type: 'damage', target: p.id, attacker: driver.id, amount: Math.round(dmg), headshot: false, x: p.x, y: p.y + 1.2, z: p.z });
          v.speed *= 0.7;
          if (p.health <= 0) sim.kill(p, driver, 'vehicle');
        }
        break;
      }
    }
  }
}

export function wreck(sim: Sim, v: VehicleState): void {
  v.wreckedAt = sim.time;
  v.health = 0;
  for (const pid of v.seats) {
    if (pid === null) continue;
    const p = sim.players.get(pid);
    if (p) sim.exitVehicle(p);
  }
}

export function damageVehicle(sim: Sim, v: VehicleState, amount: number): void {
  if (v.wreckedAt > 0) return;
  v.health -= amount;
  if (v.health <= 0) wreck(sim, v);
}
