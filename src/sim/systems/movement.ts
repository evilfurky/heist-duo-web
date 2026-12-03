import { CHARACTER, WORLD } from '../../content/tuning';
import { BTN, type InputFrame } from '../types';
import type { CollisionWorld } from '../world';

/** The subset of player state the character controller reads and writes (shared with client prediction). */
export interface CharacterBody {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  onGround: boolean;
}

export interface MoveOptions { speedMul: number }

const tmp = { x: 0, z: 0, nx: 0, nz: 0 };

/** Kinematic character controller: camera-relative movement, sprint, jump, gravity, step-up, wall sliding. */
export function stepCharacter(b: CharacterBody, input: InputFrame, dt: number, world: CollisionWorld, opts: MoveOptions): { jumped: boolean } {
  const sprint = (input.buttons & BTN.sprint) !== 0;
  const speed = (sprint ? CHARACTER.sprintSpeed : CHARACTER.walkSpeed) * opts.speedMul;
  let f = input.forward, r = input.right;
  const len = Math.hypot(f, r);
  if (len > 1) { f /= len; r /= len; }
  const sy = Math.sin(input.yaw), cy = Math.cos(input.yaw);
  // Camera looks along +Z at yaw 0; right is -X at yaw 0 (three.js right-handed, camera behind player).
  const wishX = sy * f - cy * r;
  const wishZ = cy * f + sy * r;
  const targetVx = wishX * speed, targetVz = wishZ * speed;
  const accel = (b.onGround ? CHARACTER.accelGround : CHARACTER.accelAir) * dt;
  b.vx += clampStep(targetVx - b.vx, accel);
  b.vz += clampStep(targetVz - b.vz, accel);

  let jumped = false;
  if (b.onGround && (input.buttons & BTN.jump) !== 0) {
    b.vy = CHARACTER.jumpSpeed;
    b.onGround = false;
    jumped = true;
  }
  b.vy -= CHARACTER.gravity * dt;

  let nx = b.x + b.vx * dt;
  let nz = b.z + b.vz * dt;
  let ny = b.y + b.vy * dt;

  if (world.resolveCircle(nx, nz, CHARACTER.radius, b.y, CHARACTER.height, tmp)) {
    nx = tmp.x; nz = tmp.z;
    // Remove velocity into the wall so the player slides.
    const nl = Math.hypot(tmp.nx, tmp.nz);
    if (nl > 1e-6) {
      const ux = tmp.nx / nl, uz = tmp.nz / nl;
      const into = b.vx * ux + b.vz * uz;
      if (into < 0) { b.vx -= into * ux; b.vz -= into * uz; }
    }
  }

  // Keep the player on the island.
  const rr = Math.hypot(nx, nz);
  if (rr > WORLD.playableRadius) { nx *= WORLD.playableRadius / rr; nz *= WORLD.playableRadius / rr; }

  const ground = world.groundHeight(nx, nz, CHARACTER.radius, Math.max(b.y, ny));
  if (ny <= ground) {
    ny = ground;
    b.vy = 0;
    b.onGround = true;
  } else if (b.onGround && ny - ground < CHARACTER.stepHeight && b.vy <= 0) {
    // Snap down small steps while walking.
    ny = ground; b.vy = 0;
  } else {
    b.onGround = false;
  }

  b.x = nx; b.y = ny; b.z = nz;
  if (len > 0.05) {
    const targetYaw = Math.atan2(wishX, wishZ);
    let d = targetYaw - b.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    b.yaw += d * Math.min(1, CHARACTER.turnLerp * dt);
  }
  return { jumped };
}

function clampStep(v: number, max: number): number {
  return v > max ? max : v < -max ? -max : v;
}
