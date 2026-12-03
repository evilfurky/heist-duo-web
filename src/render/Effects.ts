import * as THREE from 'three';
import { textSprite } from './textures';

interface Timed { obj: THREE.Object3D; life: number; max: number; vy?: number; fade?: THREE.Material }

/** Tracers, muzzle flashes, hit sparks and floating damage numbers. Subtle and tunable (P4). */
export class Effects {
  readonly root = new THREE.Group();
  private readonly items: Timed[] = [];
  private readonly tracerMat = new THREE.LineBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.85 });
  private readonly flashMat = new THREE.SpriteMaterial({ color: 0xffd36b, transparent: true, opacity: 0.95, depthWrite: false });
  private readonly sparkGeo = new THREE.SphereGeometry(0.08, 6, 4);
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
  intensity = 1;

  tracer(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number): void {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(fx, fy, fz), new THREE.Vector3(tx, ty, tz)]);
    const mat = this.tracerMat.clone();
    const line = new THREE.Line(g, mat);
    this.add({ obj: line, life: 0.08, max: 0.08, fade: mat });
    const flash = new THREE.Sprite(this.flashMat.clone());
    flash.position.set(fx + (tx - fx) * 0.02, fy, fz + (tz - fz) * 0.02);
    flash.scale.setScalar(0.45 * this.intensity);
    this.add({ obj: flash, life: 0.05, max: 0.05, fade: flash.material });
  }

  spark(x: number, y: number, z: number): void {
    const s = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    s.position.set(x, y, z);
    this.add({ obj: s, life: 0.12, max: 0.12 });
  }

  floatingNumber(x: number, y: number, z: number, text: string, color: string): void {
    const s = textSprite(text, 0.5, { width: 160, height: 64, color, stroke: 'rgba(0,0,0,0.6)' });
    s.position.set(x + (Math.random() - 0.5) * 0.4, y, z);
    this.add({ obj: s, life: 0.9, max: 0.9, vy: 1.4, fade: s.material });
  }

  private add(t: Timed): void {
    this.root.add(t.obj);
    this.items.push(t);
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const t = this.items[i];
      if (!t) continue;
      t.life -= dt;
      if (t.vy) t.obj.position.y += t.vy * dt;
      if (t.fade) (t.fade as THREE.Material & { opacity: number }).opacity = Math.max(0, t.life / t.max);
      if (t.life <= 0) {
        this.root.remove(t.obj);
        const m = t.obj as THREE.Mesh;
        if (m.geometry && m.geometry !== this.sparkGeo) m.geometry.dispose();
        if (t.fade) t.fade.dispose();
        this.items.splice(i, 1);
      }
    }
  }
}
