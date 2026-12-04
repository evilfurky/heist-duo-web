import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: number;
  /** Placement of the part inside the merged mesh. */
  position?: THREE.Vector3Like;
  rotation?: THREE.Euler;
  scale?: THREE.Vector3Like;
}

/**
 * Bakes several single-colour parts into one geometry with vertex colours, so a figure made of
 * many primitives costs one draw call. Use with a material that has `vertexColors: true`.
 */
export function mergeColored(parts: ColoredPart[]): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const out: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  for (const p of parts) {
    const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone());
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    q.setFromEuler(p.rotation ?? new THREE.Euler());
    m.compose(new THREE.Vector3().copy(p.position ?? { x: 0, y: 0, z: 0 }), q, new THREE.Vector3().copy(p.scale ?? { x: 1, y: 1, z: 1 }));
    g.applyMatrix4(m);
    c.setHex(p.color).convertSRGBToLinear();
    const n = g.attributes.position!.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.push(g);
  }
  const merged = mergeGeometries(out, false);
  if (!merged) throw new Error('mergeColored: incompatible parts');
  for (const g of out) g.dispose();
  return merged;
}
