import * as THREE from 'three';
import { VEHICLES, type VehicleId } from '../content/vehicles';
import type { NetVehicle } from '../net/protocol';
import { mergeColored, type ColoredPart } from './merge';
import type { SkidMarks } from './SkidMarks';

/** Sideways speed (m/s) above which tyres leave marks and kick up dust. */
const SKID_SLIP = 2.2;

const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 14);
wheelGeo.rotateZ(Math.PI / 2);
const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.9 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fd6ff, vertexColors: false, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.75 });
const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 });
const TAIL_IDLE = 0.6;
const TAIL_BRAKE = 2.4;
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2626, roughness: 1 });

interface CarParts { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; tails: THREE.BufferGeometry }
const partsCache = new Map<string, CarParts>();

function carParts(kind: VehicleId, ownerColor: number | null): CarParts {
  const key = `${kind}:${ownerColor ?? 'none'}`;
  const hit = partsCache.get(key);
  if (hit) return hit;
  const d = VEHICLES[kind];
  const box = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);
  const lowH = kind === 'sports' ? 0.55 : kind === 'van' ? 1.2 : 0.7;
  const body: ColoredPart[] = [{ geo: box(d.width, lowH, d.length), color: d.color, position: { x: 0, y: 0.35 + lowH / 2, z: 0 } }];
  const glass: ColoredPart[] = [];
  if (kind === 'pickup') {
    const cabY = 0.35 + lowH + 0.37, cabZ = d.length * 0.12;
    body.push({ geo: box(d.width * 0.95, 0.75, d.length * 0.38), color: d.color, position: { x: 0, y: cabY, z: cabZ } });
    glass.push({ geo: box(d.width * 0.97, 0.45, d.length * 0.3), color: 0xffffff, position: { x: 0, y: cabY + 0.08, z: cabZ } });
  } else if (kind === 'van') {
    glass.push({ geo: box(d.width * 1.01, 0.5, d.length * 0.22), color: 0xffffff, position: { x: 0, y: 0.35 + lowH * 0.75, z: d.length * 0.36 } });
  } else {
    const cabH = kind === 'sports' ? 0.45 : 0.65;
    glass.push({ geo: box(d.width * 0.86, cabH, d.length * 0.48), color: 0xffffff, position: { x: 0, y: 0.35 + lowH + cabH / 2, z: -d.length * 0.05 } });
    body.push({ geo: box(d.width * 0.88, 0.08, d.length * 0.4), color: d.color, position: { x: 0, y: 0.35 + lowH + cabH, z: -d.length * 0.06 } });
  }
  const tails: ColoredPart[] = [];
  for (const s of [-1, 1]) {
    body.push({ geo: box(0.32, 0.16, 0.06), color: 0xfff6c8, position: { x: s * d.width * 0.32, y: 0.35 + lowH * 0.65, z: d.length / 2 + 0.01 } });
    tails.push({ geo: box(0.3, 0.14, 0.06), color: 0xffffff, position: { x: s * d.width * 0.34, y: 0.35 + lowH * 0.7, z: -d.length / 2 - 0.01 } });
  }
  if (ownerColor !== null) body.push({ geo: box(0.35, 0.02, d.length * 0.98), color: ownerColor, position: { x: 0, y: 0.35 + lowH + 0.012, z: 0 } });
  const out = { body: mergeColored(body), glass: mergeColored(glass), tails: mergeColored(tails) };
  partsCache.set(key, out);
  return out;
}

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
  private readonly chassisMesh: THREE.Mesh;
  private spin = 0;
  private wrecked = false;

  constructor(kind: VehicleId, ownerColor: number | null) {
    const d = VEHICLES[kind];
    const g = this.chassis;
    this.root.add(g);
    this.halfTrack = d.width / 2 - 0.12;
    this.rearAxle = -(d.length / 2 - 0.75);
    // Opaque body, glass and tail lights are three merged meshes (cached per model and colour).
    const parts = carParts(kind, ownerColor);
    this.chassisMesh = new THREE.Mesh(parts.body, bodyMat);
    const glass = new THREE.Mesh(parts.glass, glassMat);
    const tails = new THREE.Mesh(parts.tails, this.tailMat);
    g.add(this.chassisMesh, glass, tails);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(x * (d.width / 2 - 0.12), 0.38, z * (d.length / 2 - 0.75));
      w.rotation.order = 'YXZ';
      this.wheels.push(w);
      this.root.add(w);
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
      this.chassisMesh.material = wreckMat;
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
