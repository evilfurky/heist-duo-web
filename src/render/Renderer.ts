import * as THREE from 'three';
import { CAMERA } from '../content/tuning';
import type { ViewState } from '../net/GameClient';
import type { Snapshot } from '../net/protocol';
import type { SimEvent } from '../sim/types';
import type { CollisionWorld } from '../sim/world';
import { CameraRig } from './CameraRig';
import { CharacterView } from './CharacterView';
import { SkidMarks } from './SkidMarks';
import { Effects } from './Effects';
import { ModelLibrary } from './ModelLibrary';
import { ShopView } from './ShopView';
import { VehicleView } from './VehicleView';
import { WorldBuilder } from './WorldBuilder';
import { qualitySettings, type QualitySettings, type QualityTier } from './quality';

const SKY = 0xbfe6ff;

export interface RenderStats { drawCalls: number; triangles: number; geometries: number; textures: number }

/** Three.js view of the game. Reads state only; never changes the simulation (§4.1). */
/** Shop name signs hide beyond this distance (unreadable, and each is a draw call). */
const SHOP_SIGN_RANGE = 110;

export class Renderer {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.1, 900);
  readonly gl: THREE.WebGLRenderer;
  readonly rig: CameraRig;
  readonly models = new ModelLibrary();
  readonly effects = new Effects();
  readonly skids = new SkidMarks();
  private world: WorldBuilder;
  private readonly sun = new THREE.DirectionalLight(0xfff4e0, 2.3);
  private readonly hemi = new THREE.HemisphereLight(0xcfe9ff, 0x6f8f5a, 1.15);
  private readonly chars = new Map<number, CharacterView>();
  private readonly cars = new Map<number, VehicleView>();
  private readonly shops = new Map<string, ShopView>();
  private readonly bags = new Map<number, THREE.Object3D>();
  private bagTemplate: THREE.Object3D | null = null;
  private time = 0;
  quality: QualitySettings;
  localPlayerId = -1;
  highlightLotId: string | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly collision: CollisionWorld, tier: QualityTier) {
    this.quality = qualitySettings(tier);
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: this.quality.antialias, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(SKY);
    this.rig = new CameraRig(this.camera, collision);
    this.sun.position.set(60, 120, 40);
    this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.effects.root, this.skids.root);
    this.world = new WorldBuilder(this.models, this.quality);
    this.applyQuality();
    this.world.build();
    this.scene.add(this.world.root);
    for (const lot of collision.lots) {
      const v = new ShopView(lot, this.models);
      this.shops.set(lot.lot.id, v);
      this.scene.add(v.root);
    }
    void this.models.clone('pickup.moneybag').then((m) => { this.bagTemplate = m; });
    this.resize();
  }

  setQuality(tier: QualityTier, resolutionScale = this.quality.resolutionScale): void {
    this.quality = qualitySettings(tier, resolutionScale);
    this.applyQuality();
  }

  private applyQuality(): void {
    const q = this.quality;
    this.gl.setPixelRatio(q.pixelRatio);
    this.gl.shadowMap.enabled = q.shadows;
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
    const r = q.shadowRadius;
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.map?.dispose();
    (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.scene.fog = new THREE.Fog(SKY, q.fogFar * 0.35, q.fogFar);
    this.camera.far = q.drawDistance;
    this.skids.puffsEnabled = q.tier !== 'low';
    this.camera.updateProjectionMatrix();
    this.resize();
  }

  canvasHeight(): number { return this.canvas.clientHeight || innerHeight; }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  onEvents(events: SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'shot') {
        this.effects.tracer(e.fx, e.fy, e.fz, e.tx, e.ty, e.tz);
        if (e.hit) this.effects.spark(e.tx, e.ty, e.tz);
        if (e.shooter === this.localPlayerId) { this.rig.shake(0.12); this.rig.kick(CAMERA.recoilKick * (e.weapon === 'shotgun' ? 3 : e.weapon === 'rifle' ? 1.4 : 1)); }
      } else if (e.type === 'damage') {
        const mine = e.attacker === this.localPlayerId;
        const me = e.target === this.localPlayerId;
        if (mine || me) this.effects.floatingNumber(e.x, e.y, e.z, `${e.headshot ? '!' : ''}${e.amount}`, me ? '#ff6b6b' : e.headshot ? '#ffd23f' : '#ffffff');
        if (me) this.rig.shake(0.35);
      }
    }
  }

  render(view: ViewState, dt: number): void {
    this.time += dt;
    const snap = view.snap;
    const me = view.players.find((p) => p.local);
    const myDuo = me?.duo ?? -1;
    const duoColor = (d: number) => snap.duos[d]?.color ?? 0xffffff;

    // Characters.
    const seen = new Set<number>();
    for (const p of view.players) {
      seen.add(p.id);
      let c = this.chars.get(p.id);
      if (!c) {
        c = new CharacterView(p.id, duoColor(p.duo), p.local);
        this.chars.set(p.id, c);
        this.scene.add(c.root);
      }
      c.update(p, dt, this.camera, p.duo === myDuo, duoColor(p.duo));
      // Hide your own character when a wall pushes the camera right up against it.
      if (p.local) c.root.visible = p.veh >= 0 || this.rig.actualDistance === 0 || this.rig.actualDistance >= CAMERA.hideSelfDistance;
    }
    for (const [id, c] of this.chars) if (!seen.has(id)) { this.scene.remove(c.root); c.dispose(); this.chars.delete(id); }

    // Vehicles.
    const seenV = new Set<number>();
    for (const v of view.vehicles) {
      seenV.add(v.id);
      let cv = this.cars.get(v.id);
      if (!cv) {
        const owner = snap.players.find((p) => p.id === v.owner);
        cv = new VehicleView(v.kind, owner ? duoColor(owner.duo) : null);
        this.cars.set(v.id, cv);
        this.scene.add(cv.root);
      }
      cv.update(v, dt, this.skids);
    }
    for (const [id, cv] of this.cars) if (!seenV.has(id)) { this.scene.remove(cv.root); this.cars.delete(id); }

    this.updateShops(snap, myDuo);
    this.updateBags(snap);

    // Camera follows the local player (or their car).
    if (me) {
      const car = me.veh >= 0 ? view.vehicles.find((v) => v.id === me.veh) : undefined;
      const target = new THREE.Vector3(car ? car.x : me.x, car ? 0.4 : me.y, car ? car.z : me.z);
      this.rig.update(target, dt, car ? { yaw: car.yaw, speed: car.speed } : null);
      this.sun.position.set(target.x + 60, 120, target.z + 40);
      this.sun.target.position.copy(target);
    }
    this.world.update(this.time);
    this.effects.update(dt);
    this.skids.update(dt);
    this.gl.render(this.scene, this.camera);
  }

  private updateShops(snap: Snapshot, myDuo: number): void {
    const byLot = new Map(snap.shops.map((s) => [s.lotId, s]));
    for (const [lotId, view] of this.shops) {
      const s = byLot.get(lotId);
      view.root.visible = !!s;
      if (!s) continue;
      const state = s.owner === this.localPlayerId ? 'mine' : s.ownerDuo === myDuo && myDuo >= 0 ? 'ally' : 'enemy';
      view.update(s, this.time, state, snap.duos[s.ownerDuo]?.color ?? 0x888888);
      view.beacon.visible = lotId === this.highlightLotId;
      view.setSignVisible(this.camera.position.distanceToSquared(view.root.position) < SHOP_SIGN_RANGE * SHOP_SIGN_RANGE);
    }
  }

  private updateBags(snap: Snapshot): void {
    const seen = new Set<number>();
    for (const b of snap.bags) {
      seen.add(b.id);
      let o = this.bags.get(b.id);
      if (!o) {
        o = this.bagTemplate ? this.bagTemplate.clone(true) : this.models.placeholder('pickup.moneybag', 0.6, 0.6, 0.6);
        this.bags.set(b.id, o);
        this.scene.add(o);
      }
      o.position.set(b.x, 0.35 + Math.sin(this.time * 3 + b.id) * 0.12, b.z);
      o.rotation.y = this.time * 1.5;
    }
    for (const [id, o] of this.bags) if (!seen.has(id)) { this.scene.remove(o); this.bags.delete(id); }
  }

  /** Projects a world point to CSS pixels; null when behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight };
  }

  stats(): RenderStats {
    const i = this.gl.info;
    return { drawCalls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
  }
}
