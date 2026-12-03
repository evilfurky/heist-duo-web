import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MODEL_BY_ID, type AssetCategory, type ModelAsset } from '../content/assets.manifest';

/** Flat placeholder colours per category (§8.4). */
const PH_COLORS: Record<AssetCategory, number> = {
  building: 0x9aa3ad, shop: 0xd9b26f, prop: 0x6fbf73, vehicle: 0x5a8fd9, weapon: 0x444444, character: 0xe0a070, pickup: 0x3fbf5f, sfx: 0xffffff, music: 0xffffff, ui: 0xffffff,
};

interface Loaded { scene: THREE.Group; size: THREE.Vector3; min: THREE.Vector3 }

/**
 * Loads GLB models by logical asset id (relative URLs only), normalizes their scale with `fit`,
 * and hands out clones or instanced meshes. Missing assets become obvious placeholders.
 */
export class ModelLibrary {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<Loaded | null>>();
  showPlaceholderTint = false;

  asset(id: string): ModelAsset | undefined {
    return MODEL_BY_ID.get(id);
  }

  load(id: string): Promise<Loaded | null> {
    let p = this.cache.get(id);
    if (p) return p;
    const a = MODEL_BY_ID.get(id);
    if (!a?.url) {
      p = Promise.resolve(null);
    } else {
      const url = a.url;
      p = this.loader.loadAsync(url).then((gltf) => {
        const scene = gltf.scene;
        const box = new THREE.Box3().setFromObject(scene);
        const size = box.getSize(new THREE.Vector3());
        if (a.fit) {
          const s = a.fit / Math.max(size.x, size.z);
          scene.scale.setScalar(s);
          scene.position.set(-(box.min.x + size.x / 2) * s, -box.min.y * s, -(box.min.z + size.z / 2) * s);
        }
        if (a.yaw) scene.rotation.y = a.yaw;
        const wrapper = new THREE.Group();
        wrapper.add(scene);
        wrapper.updateMatrixWorld(true);
        const b2 = new THREE.Box3().setFromObject(wrapper);
        wrapper.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              const sm = mat as THREE.MeshStandardMaterial;
              if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
              sm.metalness = Math.min(sm.metalness ?? 0, 0.2);
              if (/Glow|Neon/i.test(sm.name)) { sm.emissive = sm.color.clone(); sm.emissiveIntensity = 0.9; }
              if (/Glass/i.test(sm.name)) { sm.transparent = true; sm.opacity = 0.45; sm.depthWrite = false; }
            }
          }
        });
        return { scene: wrapper, size: b2.getSize(new THREE.Vector3()), min: b2.min.clone() };
      }).catch((e: unknown) => {
        console.warn(`[assets] failed to load ${id} (${url})`, e);
        return null;
      });
    }
    this.cache.set(id, p);
    return p;
  }

  /** Placeholder primitive at roughly the right size, flat colour per category, with a PH tint (§8.4). */
  placeholder(id: string, w: number, h: number, d: number): THREE.Mesh {
    const cat = MODEL_BY_ID.get(id)?.category ?? 'prop';
    const color = new THREE.Color(PH_COLORS[cat]);
    if (this.showPlaceholderTint) color.lerp(new THREE.Color(0xff00ff), 0.5);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    mesh.position.y = h / 2;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.placeholder = id;
    return mesh;
  }

  /** A clone of a loaded model (geometry and materials shared). */
  async clone(id: string): Promise<THREE.Object3D | null> {
    const l = await this.load(id);
    return l ? l.scene.clone(true) : null;
  }

  /**
   * One InstancedMesh per sub-mesh for many copies of a model (§8.5 draw-call budget).
   * Each transform is [x, z, yaw, scale].
   */
  async instanced(id: string, transforms: [number, number, number, number][]): Promise<THREE.Group | null> {
    const l = await this.load(id);
    if (!l || transforms.length === 0) return null;
    const group = new THREE.Group();
    const tmp = new THREE.Matrix4();
    const inst = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    l.scene.updateMatrixWorld(true);
    l.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const im = new THREE.InstancedMesh(m.geometry, m.material, transforms.length);
      im.castShadow = true;
      im.receiveShadow = true;
      transforms.forEach(([x, z, yaw, s], i) => {
        q.setFromAxisAngle(up, yaw);
        inst.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
        tmp.multiplyMatrices(inst, m.matrixWorld);
        im.setMatrixAt(i, tmp);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    return group;
  }
}
