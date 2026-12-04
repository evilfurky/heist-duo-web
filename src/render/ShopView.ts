import * as THREE from 'three';
import { BUSINESS_TYPES } from '../content/businessTypes';
import { facingYaw } from '../content/map';
import type { NetShop } from '../net/protocol';
import type { LotGeometry } from '../sim/world';
import type { ModelLibrary } from './ModelLibrary';
import { textSprite, updateTextSprite } from './textures';

const ringGeo = new THREE.RingGeometry(1.45, 1.8, 48);
ringGeo.rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(1.45, 48);
discGeo.rotateX(-Math.PI / 2);

/** A shop on a lot: level model, owner sign, register floor circle and robbery progress ring. */
export class ShopView {
  readonly root = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private level = -1;
  private readonly sign: THREE.Sprite;
  private signText = '';
  private readonly ring: THREE.Mesh;
  private readonly disc: THREE.Mesh;
  private readonly progress: THREE.Mesh;
  private readonly floor: THREE.Mesh;
  private loading = 0;
  readonly beacon: THREE.Mesh;

  constructor(readonly geo: LotGeometry, private readonly models: ModelLibrary) {
    const lot = geo.lot;
    this.root.position.set(lot.x, 0, lot.z);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(lot.w, lot.d), new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.95 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = 0.03;
    this.floor.receiveShadow = true;
    this.root.add(this.floor);
    this.sign = textSprite(' ', 1.1, { width: 512, height: 96 });
    this.sign.position.set(0, 8.2, 0);
    this.root.add(this.sign);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false }));
    this.disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.25, depthWrite: false }));
    this.progress = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.2, 48, 1, 0, 0.001), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.progress.rotation.x = -Math.PI / 2;
    for (const m of [this.ring, this.disc, this.progress]) m.position.set(geo.registerX - lot.x, 0.08, geo.registerZ - lot.z);
    this.root.add(this.ring, this.disc, this.progress);
    // Pulsing beacon above the shop (nearest enemy shop after the tutorial, §1.1).
    this.beacon = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.8, 4), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.9 }));
    this.beacon.rotation.x = Math.PI;
    this.beacon.position.y = 11;
    this.beacon.visible = false;
    this.root.add(this.beacon);
  }

  setSignVisible(v: boolean): void { this.sign.visible = v; }

  update(s: NetShop, t: number, ownState: 'mine' | 'ally' | 'enemy', ownerColor: number): void {
    if (s.level !== this.level) void this.setLevel(s.level);
    const text = `${s.ownerName}  •  Lv ${s.level} ${BUSINESS_TYPES[s.business].name}${s.offline ? '  (away)' : ''}`;
    const key = `${text}|${ownState}`;
    if (key !== this.signText) {
      this.signText = key;
      const c = ownState === 'enemy' ? `rgba(${(ownerColor >> 16) & 255},${(ownerColor >> 8) & 255},${ownerColor & 255},0.9)` : ownState === 'mine' ? 'rgba(52,210,123,0.95)' : 'rgba(61,139,255,0.95)';
      updateTextSprite(this.sign, text, { width: 512, height: 96, bg: s.offline ? 'rgba(90,90,100,0.9)' : c, color: '#fff', radius: 40, font: '800 40px "Baloo 2", system-ui, sans-serif' });
    }
    const color = ownState === 'enemy' ? (s.cooldown > 0 ? 0x8a8a8a : 0xffd23f) : 0x34d27b;
    (this.ring.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.disc.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(t * 4) * 0.25;
    const prog = Math.max(0.001, s.rob);
    if (Math.abs((this.progress.userData.p ?? -1) - prog) > 0.005) {
      this.progress.userData.p = prog;
      this.progress.geometry.dispose();
      this.progress.geometry = new THREE.RingGeometry(1.85, 2.25, 48, 1, Math.PI / 2, -prog * Math.PI * 2);
    }
    this.progress.visible = s.rob > 0;
    this.beacon.position.y = 11 + Math.sin(t * 3) * 0.6;
    this.beacon.rotation.y = t * 2;
    const sc = 1 + Math.sin(t * 6) * 0.15;
    this.beacon.scale.setScalar(sc);
  }

  private async setLevel(level: number): Promise<void> {
    this.level = level;
    const token = ++this.loading;
    const id = `shop.l${level}`;
    const obj = await this.models.clone(id);
    if (token !== this.loading) return;
    if (this.model) this.root.remove(this.model);
    const m = obj ?? this.models.placeholder(id, 11, 5 + level, 11);
    m.rotation.y = facingYaw(this.geo.lot.facing);
    this.model = m;
    this.root.add(m);
    this.sign.position.y = Math.min(80, 6 + this.modelHeight(m));
    this.beacon.position.y = this.sign.position.y + 3;
  }

  private modelHeight(o: THREE.Object3D): number {
    const b = new THREE.Box3().setFromObject(o);
    return Number.isFinite(b.max.y) ? b.max.y : 6;
  }
}
