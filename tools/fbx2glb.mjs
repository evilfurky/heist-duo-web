// Converts FBX files to GLB using three.js loaders (pure JS, no textures: models use material colours).
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); } readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); this.onloadend?.(); }); } };
THREE.TextureLoader.prototype.load = function () { const t = new THREE.Texture(); t.image = { width: 1, height: 1 }; return t; };

const [, , input, output, scaleArg] = process.argv;
const scale = Number(scaleArg ?? '1');
const buf = fs.readFileSync(input);
const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), path.dirname(input) + '/');
obj.scale.multiplyScalar(scale);
obj.traverse((o) => {
  if (o.isMesh) {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const conv = mats.map((m) => new THREE.MeshStandardMaterial({ name: m.name, color: m.color ?? new THREE.Color(1, 1, 1), emissive: /Glow|Neon/i.test(m.name ?? '') ? (m.color ?? new THREE.Color(1, 1, 1)) : new THREE.Color(0, 0, 0), transparent: m.transparent, opacity: m.opacity ?? 1, roughness: 0.8, metalness: 0 }));
    conv.forEach((c, i) => { if (mats[i]?.map) c.name = `__TEX__${c.name}`; }); o.material = Array.isArray(o.material) ? conv : conv[0];
  }
});
const scene = new THREE.Scene(); scene.add(obj);
new GLTFExporter().parse(scene, (res) => { fs.writeFileSync(output, Buffer.from(res)); console.log(output, fs.statSync(output).size); }, (e) => { console.error(e); process.exit(1); }, { binary: true });
