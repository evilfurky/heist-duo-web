import fs from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
THREE.TextureLoader.prototype.load = function () { return new THREE.Texture(); };
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f);
  const o = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const bb = new THREE.Box3().setFromObject(o); const s = bb.getSize(new THREE.Vector3());
  let tris = 0, meshes = 0, mats = new Set();
  o.traverse((m) => { if (m.isMesh) { meshes++; tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x.name + (x.map ? '[tex]' : ''))); } });
  console.log(f.split('/').slice(-2).join('/'), 'size', s.toArray().map((v) => v.toFixed(2)).join(' x '), 'min', bb.min.toArray().map((v) => v.toFixed(1)).join(','), 'tris', tris, 'meshes', meshes, 'mats', [...mats].slice(0, 8).join('|'));
}
