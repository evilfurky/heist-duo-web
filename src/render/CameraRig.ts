import * as THREE from 'three';
import { CAMERA } from '../content/tuning';
import { clamp, wrapAngle } from '../sim/math';
import { rayBox, type Collider, type CollisionWorld } from '../sim/world';

const RAY_OFFSETS: [number, number][] = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];

/** Third-person over-the-shoulder camera with world collision and tunable shake. */
export class CameraRig {
  yaw = 0;
  pitch = -0.2;
  distance: number = CAMERA.distance;
  private shakeAmp = 0;
  private current = new THREE.Vector3();
  private initialized = false;
  private activeVolumes: Collider[] = [];
  private sinceManual = 99;
  shakeScale = 1;
  /** Right mouse held: zoom in over the shoulder. */
  aiming = false;
  private zoom = 0;
  /** Recoil: pitch kick that springs back (radians). */
  private recoil = 0;
  private readonly baseFov: number;
  private readonly aimQuat = new THREE.Quaternion();
  /** How far the camera ended up from its pivot this frame (short when walls push it in). */
  actualDistance = 0;

  constructor(readonly camera: THREE.PerspectiveCamera, private readonly world: CollisionWorld) {
    this.baseFov = camera.fov;
  }

  /** Visual gun kick for your own shots. Scaled by the shake setting; does not move your aim. */
  kick(amount: number): void {
    this.recoil = Math.min(0.08, this.recoil + amount * this.shakeScale);
  }

  rotate(dx: number, dy: number): void {
    if (dx !== 0 || dy !== 0) this.sinceManual = 0;
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, CAMERA.minPitch, CAMERA.maxPitch);
  }

  shake(amount: number): void {
    this.shakeAmp = Math.min(0.6, this.shakeAmp + amount * this.shakeScale);
  }

  update(target: THREE.Vector3, dt: number, car: { yaw: number; speed: number } | null): void {
    const inVehicle = car !== null;
    this.sinceManual += dt;
    // While driving, swing back behind the car once the player stops turning the camera.
    if (car && car.speed > CAMERA.autoFollowMinSpeed && this.sinceManual > CAMERA.autoFollowDelay) {
      const k = 1 - Math.pow(1 - CAMERA.autoFollowRate, dt);
      this.yaw += wrapAngle(car.yaw - this.yaw) * k;
      this.pitch += (CAMERA.vehiclePitch - this.pitch) * k;
    }
    this.zoom += ((this.aiming && !inVehicle ? 1 : 0) - this.zoom) * (1 - Math.pow(0.0005, dt));
    const fov = this.baseFov - (this.baseFov - CAMERA.aimFov) * this.zoom;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const dist = inVehicle ? CAMERA.vehicleDistance : this.distance - (this.distance - CAMERA.aimDistance) * this.zoom;
    const pivot = new THREE.Vector3(target.x, target.y + CAMERA.height + (inVehicle ? 0.8 : 0), target.z);
    const cp = Math.cos(this.pitch);
    // Camera sits behind the look direction (look dir = (sin yaw, cos yaw)).
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, -Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    let shoulder = inVehicle ? 0 : CAMERA.shoulderOffset;
    // Don't let the shoulder offset poke the ray origin into a wall.
    const sideHit = shoulder > 0 ? this.world.raycast(pivot.x, pivot.y, pivot.z, right.x, 0, right.z, shoulder + CAMERA.cameraRadius) : Infinity;
    if (sideHit !== Infinity) shoulder = Math.max(0, sideHit - CAMERA.cameraRadius);
    const origin = pivot.clone().addScaledVector(right, shoulder);
    // Thick ray: centre plus four rays offset by the camera radius, so the near plane never grazes a wall.
    const up = new THREE.Vector3().crossVectors(right, back).normalize();
    const reach = dist + CAMERA.cameraRadius;
    let hit = Infinity;
    // Shop volumes block the camera only while the player is outside that shop.
    const volumes = this.world.cameraVolumes.filter((v) => !(pivot.x > v.minX && pivot.x < v.maxX && pivot.z > v.minZ && pivot.z < v.maxZ));
    this.activeVolumes = volumes;
    for (const [a, b] of RAY_OFFSETS) {
      const ox = origin.x + (right.x * a + up.x * b) * CAMERA.cameraRadius;
      const oy = origin.y + (right.y * a + up.y * b) * CAMERA.cameraRadius;
      const oz = origin.z + (right.z * a + up.z * b) * CAMERA.cameraRadius;
      const t = this.world.raycast(ox, oy, oz, back.x, back.y, back.z, reach);
      if (t < hit) hit = t;
      for (const v of volumes) {
        const tv = rayBox(ox, oy, oz, back.x, back.y, back.z, v.minX, v.bottom, v.minZ, v.maxX, v.top, v.maxZ);
        if (tv >= 0 && tv < reach && tv < hit) hit = tv;
      }
    }
    let d = dist;
    if (hit !== Infinity) d = Math.max(CAMERA.minDistance * 0.3, hit - CAMERA.cameraRadius);
    const desired = origin.clone().addScaledVector(back, d);
    if (desired.y < 0.4) desired.y = 0.4;
    this.pushOut(desired);
    if (!this.initialized) { this.current.copy(desired); this.initialized = true; }
    this.current.lerp(desired, 1 - Math.pow(0.0001, dt));
    // Keep collision exact (no lerping through walls).
    if (hit !== Infinity) this.current.copy(desired);
    else this.pushOut(this.current);
    this.camera.position.copy(this.current);
    this.actualDistance = this.current.distanceTo(origin);
    const look = origin.clone().addScaledVector(back, -10);
    this.camera.lookAt(look);
    // Aim uses the steady view; recoil and shake below are cosmetic only.
    this.aimQuat.copy(this.camera.quaternion);
    if (this.recoil > 0.0005) {
      this.camera.rotateX(this.recoil);
      this.recoil *= Math.pow(0.0002, dt);
    }
    if (this.shakeAmp > 0.001) {
      this.camera.rotation.x += (Math.random() - 0.5) * this.shakeAmp * 0.05;
      this.camera.rotation.y += (Math.random() - 0.5) * this.shakeAmp * 0.05;
      this.shakeAmp *= Math.pow(0.002, dt);
    }
  }

  /** Moves a point out of any collider closer than the camera radius (sphere vs box). */
  private pushOut(p: THREE.Vector3): void {
    const r = CAMERA.cameraRadius;
    for (let iter = 0; iter < 2; iter++) {
      for (const c of [...this.world.query(p.x, p.z, r + 0.5), ...this.activeVolumes]) {
        const cx = clamp(p.x, c.minX, c.maxX), cy = clamp(p.y, c.bottom, c.top), cz = clamp(p.z, c.minZ, c.maxZ);
        const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
        const d = Math.hypot(dx, dy, dz);
        if (d >= r || d < 1e-6) continue;
        const k = (r - d) / d;
        p.x += dx * k; p.y += dy * k; p.z += dz * k;
      }
    }
  }

  /** Point the crosshair is looking at (for aiming). */
  aimPoint(maxDist: number): THREE.Vector3 {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.aimQuat);
    const o = this.camera.position;
    const hit = this.world.raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, maxDist);
    return o.clone().addScaledVector(dir, hit === Infinity ? maxDist : hit);
  }
}
