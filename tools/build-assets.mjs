// Asset pipeline: converts source models (Furkan's Blender FBX exports, Kenney CC0 GLBs) into
// optimized, self-contained GLBs in public/assets/models. Run: npm run assets (SRC env = source root).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { dedup, weld, prune, flatten, join, quantize, getBounds } from '@gltf-transform/functions';

const SRC = process.env.SRC ?? '/home/user/src-assets';
const OUT = path.resolve('public/assets/models');
fs.mkdirSync(OUT, { recursive: true });
const KC = `${SRC}/kenney_city-kit-commercial_2.1/Models/GLB format`;
const KS = `${SRC}/kenney_city-kit-suburban_20/Models/GLB format`;
const KR = `${SRC}/kenney_city-kit-roads/Models/GLB format`;
const KI = `${SRC}/kenney_city-kit-industrial_2.0/Models/GLB format`;
const KENNEY_COLORMAP = `${KI}/Textures/colormap.png`;

/** id -> source. `fbx` sources are converted with tools/fbx2glb.mjs first. */
const JOBS = [
  // Furkan / Claude-made Blender models (exported FBX). Shipped.
  { id: 'shop-l2', fbx: `${SRC}/shopLevels/Shop_L2.fbx` },
  { id: 'shop-l3', fbx: `${SRC}/shopLevels/Shop_L3.fbx` },
  { id: 'shop-l4', fbx: `${SRC}/shopLevels/Shop_L4.fbx` },
  { id: 'shop-l5', fbx: `${SRC}/shopLevels/Shop_L5.fbx` },
  { id: 'shop-l6', fbx: `${SRC}/shopLevels/Shop_L6.fbx` },
  { id: 'shop-l7', fbx: `${SRC}/shopLevels/Shop_L7.fbx` },
  { id: 'shop-l8', fbx: `${SRC}/shopLevels/Shop_L8.fbx` },
  { id: 'shop-l9', fbx: `${SRC}/shopLevels/Shop_L9.fbx` },
  { id: 'shop-l10', fbx: `${SRC}/shopLevels/Shop_L10.fbx` },
  { id: 'gunshop', fbx: `${SRC}/GunShop/GunShop.fbx`, tex: KENNEY_COLORMAP },
  { id: 'dealership', fbx: `${SRC}/Dealership/Dealership.fbx`, tex: KENNEY_COLORMAP },
  { id: 'moneybag', fbx: `${SRC}/MoneyBag/MoneyBag.fbx` },
  { id: 'parkingpad', fbx: `${SRC}/Pads/ParkingPad.fbx`, tex: KENNEY_COLORMAP },
  { id: 'checkout', fbx: `${SRC}/Checkout/Checkout.fbx` },
  { id: 'ammocrates', fbx: `${SRC}/AmmoCrates/AmmoCrates.fbx` },
  { id: 'businessprops', fbx: `${SRC}/BusinessProps/BusinessProps.fbx`, tex: KENNEY_COLORMAP },
  { id: 'leaderboard', fbx: `${SRC}/LeaderboardBoard/LeaderboardBoard.fbx`, tex: KENNEY_COLORMAP },
  // Kenney City Kits (CC0).
  ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((l) => ({ id: `k-commercial-${l}`, glb: `${KC}/building-${l}.glb` })),
  ...['a', 'b', 'c', 'd', 'e'].map((l) => ({ id: `k-skyscraper-${l}`, glb: `${KC}/building-skyscraper-${l}.glb` })),
  ...['a', 'c', 'f', 'k'].map((l) => ({ id: `k-suburban-${l}`, glb: `${KS}/building-type-${l}.glb` })),
  { id: 'k-tree-large', glb: `${KS}/tree-large.glb` },
  { id: 'k-light', glb: `${KR}/light-square.glb` },
  { id: 'k-cone', glb: `${KR}/construction-cone.glb` },
  { id: 'k-dumpster', glb: `${KR}/dumpster.glb` },
  { id: 'k-water-tower', glb: `${KI}/water-tower.glb` },
  { id: 'k-tank', glb: `${KI}/detail-tank-large.glb` },
  { id: 'k-container-a', glb: `${KI}/shipping-container-a.glb` },
];

const io = new NodeIO();
const tmp = fs.mkdtempSync('/tmp/hd-assets-');
const report = [];
for (const job of JOBS) {
  let src = job.glb;
  if (job.fbx) {
    src = path.join(tmp, `${job.id}.glb`);
    execFileSync('node', ['tools/fbx2glb.mjs', job.fbx, src], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const doc = await io.read(src);
  if (job.tex) {
    const root = doc.getRoot();
    const tex = doc.createTexture('colormap').setImage(fs.readFileSync(job.tex)).setMimeType('image/png');
    for (const m of root.listMaterials()) if (m.getName().includes('__TEX__')) { m.setBaseColorTexture(tex); m.setBaseColorFactor([1, 1, 1, 1]); m.setName(m.getName().replace('__TEX__', '')); }
  }
  await doc.transform(flatten(), dedup(), join({ keepNamed: false }), weld(), prune(), quantize());
  const out = path.join(OUT, `${job.id}.glb`);
  await io.write(out, doc);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  const size = b.max.map((v, i) => +(v - b.min[i]).toFixed(2));
  report.push({ id: job.id, bytes: fs.statSync(out).size, size, min: b.min.map((v) => +v.toFixed(2)) });
}
fs.writeFileSync('tools/assets-report.json', JSON.stringify(report, null, 1));
for (const r of report) console.log(r.id.padEnd(20), String(r.bytes).padStart(8), r.size.join(' x '), 'min', r.min.join(','));
