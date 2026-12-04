import * as THREE from 'three';
import { VEHICLES, type VehicleId } from '../content/vehicles';
import type { NetVehicle } from '../net/protocol';
import type { SkidMarks } from './SkidMarks';

/** Sideways speed (m/s) above which tyres leave marks and kick up dust. */
const SKID_SLIP = 2.2;

const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 14);
wheelGeo.rotateZ(Math.PI / 2);
const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.9 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fd6ff, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.75 });
const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff6c8, emissive: 0xfff2a0, emissiveIntensity: 0.8 });
const TAIL_IDLE = 0.6;
const TAIL_BRAKE = 2.4;
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2626, roughness: 1 });

/** Procedural cartoon cars (placeholder until CC0 car models land; ids in the asset manifest). */
export class VehicleView {
  readonly root = new THREE.Group();
  /** Body parts lean on this group (roll in turns, pitch when braking) while wheels stay planted. */
  private readonly chassis = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly tailMat = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xaa0000, emissiveIntensity: TAIL_IDLE });
  private lastYaw: number | null = null;
  private lastSpeed = 0;
  private roll = 0;
  private pitch = 0;
  private readonly halfTrack: number;
  private readonly rearAxle: number;
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private spin = 0;
  private wrecked = false;

  constructor(kind: VehicleId, ownerColor: number | null) {
    const d = VEHICLES[kind];
    this.bodyMat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.35, metalness: 0.25 });
    const g = this.chassis;
    this.root.add(g);
    this.halfTrack = d.width / 2 - 0.12;
    this.rearAxle = -(d.length / 2 - 0.75);
    const lowH = kind === 'sports' ? 0.55 : kind === 'van' ? 1.2 : 0.7;
    const body = new THREE.Mesh(new THREE.BoxGeometry(d.width, lowH, d.length), this.bodyMat);
    body.position.y = 0.35 + lowH / 2;
    g.add(body);
    if (kind === 'pickup') {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.95, 0.75, d.length * 0.38), this.bodyMat);
      cab.position.set(0, 0.35 + lowH + 0.37, d.length * 0.12);
      const win = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.97, 0.45, d.length * 0.3), glassMat);
      win.position.copy(cab.position).add(new THREE.Vector3(0, 0.08, 0));
      g.add(cab, win);
    } else if (kind === 'van') {
      const win = new THREE.Mesh(new THREE.BoxGeometry(d.width * 1.01, 0.5, d.length * 0.22), glassMat);
      win.position.set(0, 0.35 + lowH * 0.75, d.length * 0.36);
      g.add(win);
    } else {
      const cabH = kind === 'sports' ? 0.45 : 0.65;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.86, cabH, d.length * 0.48), glassMat);
      cab.position.set(0, 0.35 + lowH + cabH / 2, -d.length * 0.05);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.88, 0.08, d.length * 0.4), this.bodyMat);
      roof.position.set(0, 0.35 + lowH + cabH, -d.length * 0.06);
      g.add(cab, roof);
    }
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.06), lightMat);
      hl.position.set(s * d.width * 0.32, 0.35 + lowH * 0.65, d.length / 2 + 0.01);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.06), this.tailMat);
      tl.position.set(s * d.width * 0.34, 0.35 + lowH * 0.7, -d.length / 2 - 0.01);
      g.add(hl, tl);
    }
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(x * (d.width / 2 - 0.12), 0.38, z * (d.length / 2 - 0.75));
      w.rotation.order = 'YXZ';
      this.wheels.push(w);
      this.root.add(w);
    }
    if (ownerColor !== null) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.02, d.length * 0.98), new THREE.MeshStandardMaterial({ color: ownerColor }));
      stripe.position.set(0, 0.35 + lowH + 0.012, 0);
      if (kind === 'van' || kind === 'pickup') stripe.position.y = 0.35 + lowH + 0.012;
      g.add(stripe);
    }
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
  }

  update(v: NetVehicle, dt: number, skids?: SkidMarks): void {
    this.root.position.set(v.x, 0, v.z);
    this.root.rotation.y = v.yaw;
    this.spin += v.speed * dt / 0.38;
    // Front wheels (0 and 1) turn with the steering; positive steer is a right turn (towards -X locally).
    this.wheels.forEach((w, i) => { w.rotation.x = this.spin; w.rotation.y = i < 2 ? -v.steer * 0.45 : 0; });

    // Body lean: roll from sideways acceleration, pitch from braking and accelerating.
    const yawRate = this.lastYaw === null || dt <= 0 ? 0 : wrap(v.yaw - this.lastYaw) / dt;
    const accel = dt > 0 ? (v.speed - this.lastSpeed) / dt : 0;
    this.lastYaw = v.yaw;
    this.lastSpeed = v.speed;
    const lateral = yawRate * v.speed + v.slip * 2;
    const k = 1 - Math.pow(0.002, dt);
    this.roll += (clamp(-lateral * 0.004, -0.09, 0.09) - this.roll) * k;
    this.pitch += (clamp(accel * 0.004, -0.06, 0.06) - this.pitch) * k;
    this.chassis.rotation.set(this.pitch, 0, this.roll);

    const braking = Math.abs(v.speed) > 1 && Math.sign(accel) === -Math.sign(v.speed) && Math.abs(accel) > 8;
    this.tailMat.emissiveIntensity = braking ? TAIL_BRAKE : TAIL_IDLE;

    if (skids && !v.wrecked && (Math.abs(v.slip) > SKID_SLIP || (braking && Math.abs(v.speed) > 12))) {
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      for (const side of [-1, 1]) {
        const wx = v.x + fz * side * this.halfTrack + fx * this.rearAxle;
        const wz = v.z - fx * side * this.halfTrack + fz * this.rearAxle;
        skids.mark(wx, wz, v.yaw);
        if (Math.random() < 0.35) skids.puff(wx, wz);
      }
    }

    if (v.wrecked && !this.wrecked) {
      this.wrecked = true;
      this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material === this.bodyMat) m.material = wreckMat; });
    }
  }
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
