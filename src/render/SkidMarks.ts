import * as THREE from 'three';

const MAX_MARKS = 600;
const MAX_PUFFS = 80;

/**
 * Tyre marks and dust puffs for sliding cars. Both are ring buffers in one InstancedMesh each,
 * so skids cost two draw calls however many cars are drifting.
 */
export class SkidMarks {
  readonly root = new THREE.Group();
  private readonly marks: THREE.InstancedMesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly puffLife = new Float32Array(MAX_PUFFS);
  private readonly puffPos: THREE.Vector3[] = Array.from({ length: MAX_PUFFS }, () => new THREE.Vector3());
  private nextMark = 0;
  private nextPuff = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  /** Quality tier switch: low tier skips the dust puffs. */
  puffsEnabled = true;

  constructor() {
    const markGeo = new THREE.PlaneGeometry(0.3, 0.55);
    markGeo.rotateX(-Math.PI / 2);
    const markMat = new THREE.MeshBasicMaterial({ color: 0x15151a, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.marks = new THREE.InstancedMesh(markGeo, markMat, MAX_MARKS);
    const puffMat = new THREE.MeshBasicMaterial({ color: 0xd8d2c4, transparent: true, opacity: 0.45, depthWrite: false });
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), puffMat, MAX_PUFFS);
    for (const mesh of [this.marks, this.puffs]) {
      for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, this.hidden);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
    }
  }

  /** Lays one mark segment under a wheel at (x, z), oriented along `yaw`. */
  mark(x: number, z: number, yaw: number): void {
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(this.s.set(x, 0.035, z), this.q, new THREE.Vector3(1, 1, 1));
    this.marks.setMatrixAt(this.nextMark, this.m);
    this.nextMark = (this.nextMark + 1) % MAX_MARKS;
    this.marks.instanceMatrix.needsUpdate = true;
  }

  puff(x: number, z: number): void {
    if (!this.puffsEnabled) return;
    const i = this.nextPuff;
    this.puffPos[i]!.set(x + (Math.random() - 0.5) * 0.4, 0.3, z + (Math.random() - 0.5) * 0.4);
    this.puffLife[i] = 0.7;
    this.nextPuff = (i + 1) % MAX_PUFFS;
  }

  update(dt: number): void {
    let any = false;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const life = this.puffLife[i]!;
      if (life <= 0) continue;
      const next = life - dt;
      this.puffLife[i] = next;
      any = true;
      if (next <= 0) { this.puffs.setMatrixAt(i, this.hidden); continue; }
      const p = this.puffPos[i]!;
      p.y += dt * 0.8;
      const sc = 0.4 + (0.7 - next) * 2.2;
      this.m.compose(p, this.q.identity(), this.s.set(sc, sc, sc));
      this.puffs.setMatrixAt(i, this.m);
    }
    if (any) this.puffs.instanceMatrix.needsUpdate = true;
  }
}
