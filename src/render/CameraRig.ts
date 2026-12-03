import * as THREE from 'three';
import { CAMERA } from '../content/tuning';
import { clamp } from '../sim/math';
import type { CollisionWorld } from '../sim/world';

/** Third-person over-the-shoulder camera with world collision and tunable shake. */
export class CameraRig {
  yaw = 0;
  pitch = -0.2;
  distance: number = CAMERA.distance;
  private shakeAmp = 0;
  private current = new THREE.Vector3();
  private initialized = false;
  shakeScale = 1;

  constructor(readonly camera: THREE.PerspectiveCamera, private readonly world: CollisionWorld) {}

  rotate(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, CAMERA.minPitch, CAMERA.maxPitch);
  }

  shake(amount: number): void {
    this.shakeAmp = Math.min(0.6, this.shakeAmp + amount * this.shakeScale);
  }

  update(target: THREE.Vector3, dt: number, inVehicle: boolean): void {
    const dist = inVehicle ? CAMERA.vehicleDistance : this.distance;
    const pivot = new THREE.Vector3(target.x, target.y + CAMERA.height + (inVehicle ? 0.8 : 0), target.z);
    const cp = Math.cos(this.pitch);
    // Camera sits behind the look direction (look dir = (sin yaw, cos yaw)).
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, -Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const shoulder = inVehicle ? 0 : CAMERA.shoulderOffset;
    const origin = pivot.clone().addScaledVector(right, shoulder);
    let d = dist;
    const hit = this.world.raycast(origin.x, origin.y, origin.z, back.x, back.y, back.z, dist + CAMERA.collisionPadding);
    if (hit !== Infinity) d = Math.max(CAMERA.minDistance * 0.4, hit - CAMERA.collisionPadding);
    const desired = origin.clone().addScaledVector(back, d);
    if (desired.y < 0.4) desired.y = 0.4;
    if (!this.initialized) { this.current.copy(desired); this.initialized = true; }
    this.current.lerp(desired, 1 - Math.pow(0.0001, dt));
    // Keep collision exact (no lerping through walls).
    if (hit !== Infinity) this.current.copy(desired);
    this.camera.position.copy(this.current);
    const look = origin.clone().addScaledVector(back, -10);
    this.camera.lookAt(look);
    if (this.shakeAmp > 0.001) {
      this.camera.rotation.x += (Math.random() - 0.5) * this.shakeAmp * 0.05;
      this.camera.rotation.y += (Math.random() - 0.5) * this.shakeAmp * 0.05;
      this.shakeAmp *= Math.pow(0.002, dt);
    }
  }

  /** Point the crosshair is looking at (for aiming). */
  aimPoint(maxDist: number): THREE.Vector3 {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const o = this.camera.position;
    const hit = this.world.raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, maxDist);
    return o.clone().addScaledVector(dir, hit === Infinity ? maxDist : hit);
  }
}
