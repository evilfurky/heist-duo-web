import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP, facingDir, facingYaw, type BuildingDef } from '../content/map';
import type { ModelLibrary } from './ModelLibrary';
import { signMesh, textSprite } from './textures';
import type { QualitySettings } from './quality';

/** Builds the static island: ground, sea, roads, buildings, props and pads (P2). */
export class WorldBuilder {
  readonly root = new THREE.Group();
  private water: THREE.Mesh | null = null;
  private readonly padRings: THREE.Mesh[] = [];

  constructor(private readonly models: ModelLibrary, private readonly quality: QualitySettings) {
    this.root.name = 'world';
  }

  build(): void {
    this.buildGround();
    this.buildRoads();
    this.buildSea();
    void this.buildBuildings();
    void this.buildProps();
    this.buildPads();
  }

  update(t: number): void {
    if (this.water) (this.water.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
    for (const r of this.padRings) {
      r.rotation.z = t * 0.8;
      (r.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 3) * 0.2;
    }
  }

  private buildGround(): void {
    const R = MAP.islandRadius;
    const city = new THREE.Mesh(new THREE.CircleGeometry(MAP.ringRoadRadius + 6, 96), new THREE.MeshStandardMaterial({ color: 0x8ccf6a, roughness: 1 }));
    city.rotation.x = -Math.PI / 2;
    city.receiveShadow = true;
    this.root.add(city);
    const beach = new THREE.Mesh(new THREE.RingGeometry(MAP.ringRoadRadius + 5.9, R + 4, 96, 1), new THREE.MeshStandardMaterial({ color: 0xf2dc9b, roughness: 1 }));
    beach.rotation.x = -Math.PI / 2;
    beach.position.y = 0.005;
    beach.receiveShadow = true;
    this.root.add(beach);
    // Shallow underwater shelf so the coast reads nicely.
    const shelf = new THREE.Mesh(new THREE.RingGeometry(R + 3.9, R + 40, 96, 1), new THREE.MeshStandardMaterial({ color: 0xd9c48a, roughness: 1 }));
    shelf.rotation.x = -Math.PI / 2;
    shelf.position.y = -1.4;
    this.root.add(shelf);
    // Pale sidewalks / plazas under every city block.
    const tiles: THREE.BufferGeometry[] = [];
    for (const bx of [-120, -60, 0, 60, 120]) for (const bz of [-120, -60, 0, 60, 120]) {
      if (Math.hypot(bx, bz) > 150) continue;
      const g = new THREE.PlaneGeometry(48, 48);
      g.rotateX(-Math.PI / 2);
      g.translate(bx, 0.01, bz);
      tiles.push(g);
    }
    const merged = mergeGeometries(tiles);
    if (merged) {
      const m = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xd8d4cc, roughness: 0.95 }));
      m.receiveShadow = true;
      this.root.add(m);
    }
    // Bank plaza in a warmer stone.
    const plaza = new THREE.Mesh(new THREE.PlaneGeometry(44, 44), new THREE.MeshStandardMaterial({ color: 0xe8d9b5, roughness: 0.9 }));
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.015;
    plaza.receiveShadow = true;
    this.root.add(plaza);
  }

  private buildRoads(): void {
    const asphalt: THREE.BufferGeometry[] = [];
    const lines: THREE.BufferGeometry[] = [];
    for (const r of MAP.roads) {
      const dx = r.bx - r.ax, dz = r.bz - r.az;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const g = new THREE.PlaneGeometry(r.width, len + (len < 40 ? 1.2 : 0));
      g.rotateX(-Math.PI / 2);
      g.rotateY(yaw);
      g.translate((r.ax + r.bx) / 2, 0.02, (r.az + r.bz) / 2);
      asphalt.push(g);
      for (let s = 3; s < len - 3; s += 8) {
        const t = s / len;
        const d = new THREE.PlaneGeometry(0.3, 3.2);
        d.rotateX(-Math.PI / 2);
        d.rotateY(yaw);
        d.translate(r.ax + dx * t, 0.03, r.az + dz * t);
        lines.push(d);
      }
    }
    const a = mergeGeometries(asphalt);
    if (a) {
      const m = new THREE.Mesh(a, new THREE.MeshStandardMaterial({ color: 0x3c4048, roughness: 0.9 }));
      m.receiveShadow = true;
      this.root.add(m);
    }
    const l = mergeGeometries(lines);
    if (l) this.root.add(new THREE.Mesh(l, new THREE.MeshBasicMaterial({ color: 0xf4f1e6 })));
  }

  private buildSea(): void {
    const geo = new THREE.PlaneGeometry(1600, 1600, this.quality.tier === 'low' ? 32 : 96, this.quality.tier === 'low' ? 32 : 96);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x1d7fc4) }, uShallow: { value: new THREE.Color(0x46d0e6) }, uFogColor: { value: new THREE.Color(0xbfe6ff) }, uFogNear: { value: 150 }, uFogFar: { value: 700 } },
      vertexShader: `
        uniform float uTime; varying float vDist; varying float vWave; varying vec3 vWorld;
        void main() {
          vec3 p = position;
          float w = sin(p.x * 0.05 + uTime * 1.2) * 0.25 + cos(p.z * 0.07 + uTime * 0.9) * 0.2;
          p.y += w; vWave = w;
          vec4 wp = modelMatrix * vec4(p, 1.0); vWorld = wp.xyz;
          vec4 mv = viewMatrix * wp; vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar; uniform float uTime;
        varying float vDist; varying float vWave; varying vec3 vWorld;
        void main() {
          float r = length(vWorld.xz);
          float shore = smoothstep(260.0, 205.0, r);
          vec3 c = mix(uDeep, uShallow, shore * 0.85);
          c += vWave * 0.12;
          float foam = smoothstep(0.92, 1.0, sin(r * 0.9 - uTime * 2.0) * 0.5 + 0.5) * smoothstep(225.0, 203.0, r);
          c = mix(c, vec3(1.0), foam * 0.6);
          float f = smoothstep(uFogNear, uFogFar, vDist);
          gl_FragColor = vec4(mix(c, uFogColor, f), 1.0);
        }`,
    });
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.y = -0.45;
    this.root.add(this.water);
  }

  private async buildBuildings(): Promise<void> {
    const byModel = new Map<string, BuildingDef[]>();
    for (const b of MAP.buildings) {
      if (b.kind === 'bank') { this.root.add(this.bank(b)); continue; }
      if (b.kind === 'hospital') { this.root.add(this.hospital(b)); continue; }
      const list = byModel.get(b.modelId) ?? [];
      list.push(b);
      byModel.set(b.modelId, list);
    }
    await Promise.all([...byModel.entries()].map(async ([id, list]) => {
      const transforms = list.map((b) => [b.x, b.z, facingYaw(b.facing), 1] as [number, number, number, number]);
      const inst = await this.models.instanced(id, transforms);
      if (inst) { this.root.add(inst); return; }
      for (const b of list) {
        const ph = this.models.placeholder(id, b.w, b.h, b.d);
        ph.position.set(b.x, b.h / 2, b.z);
        ph.rotation.y = facingYaw(b.facing);
        this.root.add(ph);
      }
    }));
    // Gun shop and dealership signs.
    for (const b of MAP.buildings) {
      if (b.kind === 'gunshop') this.addSign(b, 'GUN SHOP', 0xff6a3d, b.h + 1.6);
      if (b.kind === 'dealership') this.addSign(b, 'CAR DEALER', 0x3da5ff, b.h + 2);
    }
  }

  private addSign(b: BuildingDef, text: string, color: number, y: number): void {
    const s = textSprite(text, 2.2, { bg: `#${color.toString(16).padStart(6, '0')}`, color: '#fff', width: 512, height: 110, stroke: 'rgba(0,0,0,0.25)' });
    const f = facingDir(b.facing);
    s.position.set(b.x + f.x * (b.d / 2), y, b.z + f.z * (b.d / 2));
    this.root.add(s);
  }

  private bank(b: BuildingDef): THREE.Group {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.8 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xf2b632, roughness: 0.4, metalness: 0.3, emissive: 0x3a2500 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h - 3, b.d - 4), stone);
    body.position.set(0, (b.h - 3) / 2, -2);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1, 1.2, b.d + 0.5), stone);
    roof.position.y = b.h - 2.4;
    const pediment = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1, 1, 3, 1), gold);
    pediment.scale.set(b.w / 2, 2.4, 2);
    pediment.rotation.set(Math.PI / 2, 0, 0);
    pediment.rotation.z = Math.PI;
    const ped = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1, 1.6, 2), gold);
    ped.position.set(0, b.h - 1, b.d / 2 - 1);
    const door = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 0.3), dark);
    door.position.set(0, 2.5, b.d / 2 - 4 + 0.2);
    g.add(body, roof, ped, door);
    for (let i = -2; i <= 2; i++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, b.h - 3.6, 12), stone);
      col.position.set(i * (b.w / 5.4), (b.h - 3.6) / 2, b.d / 2 - 1.2);
      g.add(col);
    }
    const steps = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.7, 0.4, 3), stone);
    steps.position.set(0, 0.2, b.d / 2 + 1);
    g.add(steps);
    const sign = signMesh('BANK', 8, 1.6, { color: '#3a2500', font: '900 120px "Baloo 2", system-ui, sans-serif' });
    sign.position.set(0, b.h - 1, b.d / 2 + 0.02);
    g.add(sign);
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.position.set(b.x, 0, b.z);
    g.rotation.y = facingYaw(b.facing);
    return g;
  }

  private hospital(b: BuildingDef): THREE.Group {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf7f9fb, roughness: 0.7 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x8fd0ff, roughness: 0.3, emissive: 0x0a2030 });
    const red = new THREE.MeshStandardMaterial({ color: 0xe8413c, emissive: 0x401010 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), white);
    body.position.y = b.h / 2;
    g.add(body);
    for (let floor = 0; floor < 3; floor++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.1, 1.6, b.d + 0.1), blue);
      band.position.y = 3 + floor * 4.6;
      g.add(band);
    }
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 0.4), red);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 0.4), red);
    crossV.position.set(0, b.h - 2.4, b.d / 2 + 0.2);
    crossH.position.copy(crossV.position);
    g.add(crossV, crossH);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 5), white);
    canopy.position.set(0, 4, b.d / 2 + 2.5);
    g.add(canopy);
    const sign = signMesh('HOSPITAL', 9, 1.4, { color: '#e8413c', font: '900 110px "Baloo 2", system-ui, sans-serif' });
    sign.position.set(0, 5.2, b.d / 2 + 0.02);
    g.add(sign);
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.position.set(b.x, 0, b.z);
    g.rotation.y = facingYaw(b.facing);
    return g;
  }

  private async buildProps(): Promise<void> {
    const palms = MAP.props.filter((p) => p.modelId.startsWith('prop.palm'));
    this.root.add(proceduralPalms(palms.map((p) => [p.x, p.z, p.rot, p.scale / 2.6])));
    const lights = MAP.props.filter((p) => p.modelId === 'prop.streetlight');
    const inst = await this.models.instanced('prop.streetlight', lights.map((p) => [p.x, p.z, p.rot, 3.4]));
    if (inst) this.root.add(inst);
  }

  private buildPads(): void {
    const labels: Record<string, [string, string]> = {
      bankDeposit: ['BANK', '#f2b632'], gunShop: ['GUNS', '#ff6a3d'], vehicleShop: ['CARS', '#3da5ff'], parking: ['P', '#34d27b'],
    };
    for (const pad of MAP.pads) {
      const [text, color] = labels[pad.kind] ?? ['?', '#fff'];
      const disc = new THREE.Mesh(new THREE.CircleGeometry(pad.radius, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }));
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(pad.x, 0.06, pad.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(pad.radius - 0.25, pad.radius, 40, 1, 0, Math.PI * 1.6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(pad.x, 0.07, pad.z);
      this.padRings.push(ring);
      const label = textSprite(text, pad.kind === 'parking' ? 0.9 : 1.1, { bg: color, color: '#fff', width: pad.kind === 'parking' ? 96 : 256, height: 96, radius: 40 });
      label.position.set(pad.x, 2.6, pad.z);
      this.root.add(disc, ring, label);
    }
  }
}

/** Simple CC0-safe procedural palm trees, instanced (trunk + leaves). */
function proceduralPalms(list: [number, number, number, number][]): THREE.Group {
  const g = new THREE.Group();
  if (!list.length) return g;
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 7, 7);
  trunkGeo.translate(0, 3.5, 0);
  const leafGeo = new THREE.ConeGeometry(0.9, 3.6, 4, 1);
  leafGeo.rotateZ(Math.PI / 2);
  leafGeo.scale(1, 0.25, 1);
  leafGeo.translate(1.8, 7, 0);
  const leaves: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const l = leafGeo.clone();
    l.rotateY((i / 6) * Math.PI * 2);
    leaves.push(l);
  }
  const leafMerged = mergeGeometries(leaves);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x9a6b3f, roughness: 1 }), list.length);
  const crowns = new THREE.InstancedMesh(leafMerged ?? leafGeo, new THREE.MeshStandardMaterial({ color: 0x3aa655, roughness: 0.9, flatShading: true }), list.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  list.forEach(([x, z, rot, s], i) => {
    q.setFromEuler(new THREE.Euler(0.05 * Math.sin(rot * 3), rot, 0.06 * Math.cos(rot * 2)));
    m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
  });
  trunks.castShadow = crowns.castShadow = true;
  g.add(trunks, crowns);
  return g;
}
