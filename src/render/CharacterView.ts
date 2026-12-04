import * as THREE from 'three';
import type { WeaponId } from '../content/weapons';
import type { ViewPlayer } from '../net/GameClient';
import { mergeColored, type ColoredPart } from './merge';
import { textSprite, updateTextSprite } from './textures';

/** Name tags and health bars hide beyond this distance (allies' tags always show). */
const LABEL_RANGE = 70;

const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const HAIR = [0x2b1d14, 0x5a3825, 0xd8b46a, 0x111111, 0xa33b20];
const WEAPON_SIZE: Record<WeaponId, [number, number, number]> = { pistol: [0.08, 0.14, 0.32], smg: [0.09, 0.16, 0.5], shotgun: [0.1, 0.13, 0.85], rifle: [0.09, 0.15, 0.9] };

const shared = {
  limb: new THREE.CapsuleGeometry(0.11, 0.42, 4, 8),
  leg: new THREE.CapsuleGeometry(0.13, 0.5, 4, 8),
  torso: new THREE.CapsuleGeometry(0.26, 0.38, 4, 10),
  head: new THREE.SphereGeometry(0.27, 16, 12),
  eye: new THREE.SphereGeometry(0.04, 6, 6),
  hand: new THREE.SphereGeometry(0.085, 8, 6),
  shoe: new THREE.BoxGeometry(0.2, 0.1, 0.3),
  bag: new THREE.SphereGeometry(0.32, 12, 10),
  weapon: new THREE.BoxGeometry(1, 1, 1),
  cap: new THREE.SphereGeometry(0.285, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2),
  /** One material for every character; colours live in the merged geometry. */
  figureMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  gunMat: new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.5, metalness: 0.4 }),
  bagMat: new THREE.MeshStandardMaterial({ color: 0x3f8f3a, roughness: 0.9 }),
};

/**
 * Generic rounded low-poly humanoid (deliberately not a Roblox avatar look-alike, §8.3).
 * Outfit variety comes from colour swaps. Procedural walk/run/jump/seated/dead poses.
 */
export class CharacterView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly head: THREE.Mesh;
  private readonly weapon: THREE.Mesh;
  private readonly bag: THREE.Mesh;
  private readonly tag: THREE.Sprite;
  private readonly hpBar: THREE.Mesh;
  private readonly hpFill: THREE.Mesh;
  private readonly shield: THREE.Mesh;
  private phase = 0;
  private tagText = '';
  private weaponId: WeaponId | null = null;
  private deadT = 0;
  private readonly ownGeometries: THREE.BufferGeometry[];

  constructor(id: number, duoColor: number, private readonly isLocal: boolean) {
    // Each moving part is one merged, vertex-coloured mesh: 6 draw calls per character instead of 13.
    const skin = SKIN[id % SKIN.length]!;
    const hair = HAIR[(id * 3) % HAIR.length]!;
    const own: THREE.BufferGeometry[] = [];
    const part = (parts: ColoredPart[]) => { const g = mergeColored(parts); own.push(g); return new THREE.Mesh(g, shared.figureMat); };
    this.ownGeometries = own;

    const torso = part([{ geo: shared.torso, color: duoColor, position: { x: 0, y: 1.12, z: 0 }, scale: { x: 1, y: 1, z: 0.75 } }]);
    this.head = part([
      { geo: shared.head, color: skin },
      { geo: shared.cap, color: hair, position: { x: 0, y: 0.02, z: 0 }, rotation: new THREE.Euler(-0.25, 0, 0) },
      { geo: shared.eye, color: 0x15171c, position: { x: 0.09, y: 0.03, z: 0.24 } },
      { geo: shared.eye, color: 0x15171c, position: { x: -0.09, y: 0.03, z: 0.24 } },
    ]);
    this.head.position.y = 1.62;
    this.armL.position.set(0.36, 1.38, 0);
    this.armR.position.set(-0.36, 1.38, 0);
    for (const [arm, side] of [[this.armL, 1], [this.armR, -1]] as const) {
      arm.add(part([
        { geo: shared.limb, color: duoColor, position: { x: 0, y: -0.3, z: 0 } },
        { geo: shared.hand, color: skin, position: { x: 0, y: -0.6, z: 0 } },
      ]));
      arm.rotation.z = 0.08 * side;
    }
    this.legL.position.set(0.15, 0.78, 0);
    this.legR.position.set(-0.15, 0.78, 0);
    for (const leg of [this.legL, this.legR]) {
      leg.add(part([
        { geo: shared.leg, color: 0x2d3340, position: { x: 0, y: -0.38, z: 0 } },
        { geo: shared.shoe, color: 0x1b1d22, position: { x: 0, y: -0.74, z: 0.05 } },
      ]));
    }
    this.weapon = new THREE.Mesh(shared.weapon, shared.gunMat);
    this.weapon.visible = false;
    this.armR.add(this.weapon);
    this.bag = new THREE.Mesh(shared.bag, shared.bagMat);
    this.bag.position.set(0, 1.2, -0.38);
    this.bag.scale.set(1, 1.1, 0.8);
    const dollar = textSprite('$', 0.35, { color: '#fff', width: 64, height: 64 });
    dollar.position.set(0, 0, -0.3);
    this.bag.add(dollar);
    this.bag.visible = false;

    this.body.add(torso, this.head, this.armL, this.armR, this.legL, this.legR, this.bag);
    this.body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
    this.root.add(this.body);

    this.tag = textSprite(' ', 0.38, { width: 384, height: 64 });
    this.tag.position.y = 2.25;
    this.tag.renderOrder = 10;
    this.root.add(this.tag);
    this.hpBar = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.09), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.6, depthWrite: false }));
    this.hpFill = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.07), new THREE.MeshBasicMaterial({ color: 0x5be36b, depthWrite: false }));
    this.hpFill.position.z = 0.001;
    this.hpBar.add(this.hpFill);
    this.hpBar.position.y = 2.05;
    this.hpBar.visible = !isLocal;
    this.root.add(this.hpBar);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.18, depthWrite: false }));
    this.shield.position.y = 0.95;
    this.root.add(this.shield);
  }

  update(p: ViewPlayer, dt: number, camera: THREE.Camera, ally: boolean, duoColor: number): void {
    this.root.position.set(p.x, p.y, p.z);
    this.body.rotation.y = p.yaw;
    const label = `${p.name}${p.bot ? '' : ''}`;
    if (label !== this.tagText) {
      this.tagText = label;
      updateTextSprite(this.tag, label, { width: 384, height: 64, color: '#fff', bg: `rgba(${(duoColor >> 16) & 255},${(duoColor >> 8) & 255},${duoColor & 255},0.82)`, radius: 24 });
    }
    // Labels past readable range only cost draw calls.
    const near = camera.position.distanceToSquared(this.root.position) < LABEL_RANGE * LABEL_RANGE;
    this.tag.visible = !this.isLocal && p.alive && (near || ally);
    this.hpBar.visible = !this.isLocal && !ally && p.alive && p.hp < 100 && near;
    this.hpBar.quaternion.copy(camera.quaternion);
    this.hpFill.scale.x = Math.max(0.001, p.hp / 100);
    this.hpFill.position.x = -0.44 * (1 - p.hp / 100);
    this.shield.visible = p.protected && p.alive;
    this.bag.visible = p.bag > 0;

    if (p.weapon !== this.weaponId) {
      this.weaponId = p.weapon;
      if (p.weapon) {
        const [w, h, d] = WEAPON_SIZE[p.weapon];
        this.weapon.scale.set(w, h, d);
        this.weapon.position.set(0, -0.62, d / 2 - 0.05);
        this.weapon.visible = true;
      } else this.weapon.visible = false;
    }

    // Poses.
    if (!p.alive) {
      this.deadT = Math.min(1, this.deadT + dt * 3);
      this.body.rotation.x = -Math.PI / 2 * this.deadT;
      this.body.position.y = 0.25 * this.deadT;
      return;
    }
    this.deadT = 0;
    this.body.rotation.x = 0;
    this.body.position.y = 0;
    const seated = p.veh >= 0;
    const speed = seated ? 0 : p.moving;
    this.phase += dt * (4 + speed * 1.1);
    const swing = Math.min(1, speed / 7) * 0.75;
    const airborne = !seated && p.y > 0.25 && speed >= 0;
    if (seated) {
      this.legL.rotation.x = this.legR.rotation.x = -1.45;
      this.armL.rotation.x = -0.9;
    } else if (airborne) {
      this.legL.rotation.x = -0.5; this.legR.rotation.x = 0.3;
      this.armL.rotation.x = -2.4;
    } else {
      const s = Math.sin(this.phase) * swing;
      this.legL.rotation.x = s;
      this.legR.rotation.x = -s;
      this.armL.rotation.x = -s * 0.8;
    }
    // Right arm holds the weapon and follows the aim pitch.
    const aimRel = p.aimYaw - p.yaw;
    this.armR.rotation.x = p.weapon ? -Math.PI / 2 + -p.aimPitch : Math.sin(this.phase) * swing * 0.8;
    this.armR.rotation.y = p.weapon ? Math.max(-0.6, Math.min(0.6, Math.atan2(Math.sin(aimRel), Math.cos(aimRel)))) : 0;
    this.head.rotation.x = -p.aimPitch * 0.4;
    this.body.position.y = seated ? -0.35 : Math.abs(Math.sin(this.phase)) * swing * 0.06;
  }

  dispose(): void {
    for (const g of this.ownGeometries) g.dispose();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh | THREE.Sprite;
      if ((m as THREE.Sprite).isSprite) ((m as THREE.Sprite).material.map?.dispose());
    });
  }
}
