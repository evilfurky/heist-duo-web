import * as THREE from 'three';
import { VEHICLES, type VehicleId } from '../content/vehicles';
import type { NetVehicle } from '../net/protocol';

const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 14);
wheelGeo.rotateZ(Math.PI / 2);
const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.9 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fd6ff, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.75 });
const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff6c8, emissive: 0xfff2a0, emissiveIntensity: 0.8 });
const tailMat = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xaa0000, emissiveIntensity: 0.6 });
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2626, roughness: 1 });

/** Procedural cartoon cars (placeholder until CC0 car models land; ids in the asset manifest). */
export class VehicleView {
  readonly root = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private spin = 0;
  private wrecked = false;

  constructor(kind: VehicleId, ownerColor: number | null) {
    const d = VEHICLES[kind];
    this.bodyMat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.35, metalness: 0.25 });
    const g = this.root;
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
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.06), tailMat);
      tl.position.set(s * d.width * 0.34, 0.35 + lowH * 0.7, -d.length / 2 - 0.01);
      g.add(hl, tl);
    }
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(x * (d.width / 2 - 0.12), 0.38, z * (d.length / 2 - 0.75));
      this.wheels.push(w);
      g.add(w);
    }
    if (ownerColor !== null) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.02, d.length * 0.98), new THREE.MeshStandardMaterial({ color: ownerColor }));
      stripe.position.set(0, 0.35 + lowH + 0.012, 0);
      if (kind === 'van' || kind === 'pickup') stripe.position.y = 0.35 + lowH + 0.012;
      g.add(stripe);
    }
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
  }

  update(v: NetVehicle, dt: number): void {
    this.root.position.set(v.x, 0, v.z);
    this.root.rotation.y = v.yaw;
    this.spin += v.speed * dt / 0.38;
    this.wheels.forEach((w, i) => { w.rotation.x = this.spin; if (i < 2) w.rotation.y = 0; });
    if (v.wrecked && !this.wrecked) {
      this.wrecked = true;
      this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material === this.bodyMat) m.material = wreckMat; });
    }
  }
}
