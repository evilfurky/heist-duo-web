/**
 * Island map data. 1 unit = 1 metre. +X east, +Z south, Y up. Rotations are multiples of PI/2.
 *
 * SOURCE: PLACEHOLDER layout. The Roblox map export (reference/map.json, P1) was not available
 * because Roblox Studio was not running. This generator reproduces the plan's description: a round
 * island city with a grid of roads, a ring road, central bank, hospital, gun shop, vehicle shop,
 * shop lots and landmarks. Replace `MAP` with data converted from reference/map.json when it exists.
 */

export type Facing = 0 | 1 | 2 | 3; // 0: front faces +Z, 1: +X, 2: -Z, 3: -X

export interface RoadSegment { ax: number; az: number; bx: number; bz: number; width: number }

export type BuildingKind = 'bank' | 'hospital' | 'gunshop' | 'dealership' | 'filler' | 'landmark';

export interface BuildingDef {
  id: string;
  kind: BuildingKind;
  modelId: string;
  x: number; z: number;
  /** Footprint along local X and Z before rotation, and height. */
  w: number; d: number; h: number;
  facing: Facing;
}

export interface LotDef { id: string; x: number; z: number; facing: Facing; w: number; d: number }

export type PadKind = 'bankDeposit' | 'gunShop' | 'vehicleShop' | 'parking' | 'hospitalSpawn';

export interface PadDef { id: string; kind: PadKind; x: number; z: number; radius: number; facing: Facing; lotId?: string }

export interface PropDef { modelId: string; x: number; z: number; rot: number; scale: number; collider?: { w: number; d: number; h: number } }

export interface MapData {
  islandRadius: number;
  beachWidth: number;
  ringRoadRadius: number;
  roadWidth: number;
  roads: RoadSegment[];
  buildings: BuildingDef[];
  lots: LotDef[];
  pads: PadDef[];
  props: PropDef[];
  hospitalSpawns: { x: number; z: number }[];
}

const ROAD_LINES = [-150, -90, -30, 30, 90, 150];
const BLOCKS = [-120, -60, 0, 60, 120];
const ROAD_W = 12;
const RING_R = 185;
const ISLAND_R = 200;

/** Unit vector pointing out of a building's front for a facing. */
export function facingDir(f: Facing): { x: number; z: number } {
  switch (f) {
    case 0: return { x: 0, z: 1 };
    case 1: return { x: 1, z: 0 };
    case 2: return { x: 0, z: -1 };
    case 3: return { x: -1, z: 0 };
  }
}

export function facingYaw(f: Facing): number {
  return (f * Math.PI) / 2;
}

/** Facing that points from (x,z) towards the island centre along the dominant axis. */
function facingToCentre(x: number, z: number): Facing {
  if (Math.abs(x) > Math.abs(z)) return x > 0 ? 3 : 1;
  return z > 0 ? 2 : 0;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildMap(): MapData {
  const roads: RoadSegment[] = [];
  for (const c of ROAD_LINES) {
    const half = Math.sqrt(RING_R * RING_R - c * c);
    roads.push({ ax: c, az: -half, bx: c, bz: half, width: ROAD_W });
    roads.push({ ax: -half, az: c, bx: half, bz: c, width: ROAD_W });
  }
  const ringSegments = 48;
  for (let i = 0; i < ringSegments; i++) {
    const a0 = (i / ringSegments) * Math.PI * 2;
    const a1 = ((i + 1) / ringSegments) * Math.PI * 2;
    roads.push({ ax: Math.cos(a0) * RING_R, az: Math.sin(a0) * RING_R, bx: Math.cos(a1) * RING_R, bz: Math.sin(a1) * RING_R, width: ROAD_W });
  }

  const buildings: BuildingDef[] = [
    { id: 'bank', kind: 'bank', modelId: 'building.bank', x: 0, z: -4, w: 28, d: 20, h: 14, facing: 0 },
    { id: 'hospital', kind: 'hospital', modelId: 'building.hospital', x: -60, z: -6, w: 26, d: 18, h: 16, facing: 0 },
    { id: 'gunshop', kind: 'gunshop', modelId: 'building.gunshop', x: 60, z: -6, w: 16, d: 13, h: 9, facing: 0 },
    { id: 'dealership', kind: 'dealership', modelId: 'building.dealership', x: 0, z: 54, w: 32, d: 17, h: 8, facing: 2 },
    { id: 'tower', kind: 'landmark', modelId: 'landmark.tower', x: 0, z: -62, w: 14, d: 14, h: 60, facing: 0 },
  ];

  const lots: LotDef[] = [];
  const pads: PadDef[] = [
    { id: 'pad-bank', kind: 'bankDeposit', x: 0, z: 10, radius: 4, facing: 0 },
    { id: 'pad-gunshop', kind: 'gunShop', x: 60, z: 4, radius: 2.4, facing: 0 },
    { id: 'pad-vehicleshop', kind: 'vehicleShop', x: 0, z: 42, radius: 2.4, facing: 2 },
  ];
  const lotCentres: [number, number][] = [
    [-60, -60], [60, -60], [-60, 60], [60, 60],
    [-120, 0], [120, 0], [0, -120], [0, 120],
    [-120, -60], [120, 60], [-60, 120], [60, -120],
  ];
  lotCentres.forEach(([x, z], i) => {
    const facing = facingToCentre(x, z);
    const id = `lot-${i + 1}`;
    lots.push({ id, x, z, facing, w: 14, d: 14 });
    const f = facingDir(facing);
    // Parking pad to the right of the shop front.
    const rx = -f.z, rz = f.x;
    pads.push({ id: `pad-park-${i + 1}`, kind: 'parking', x: x + f.x * 4 + rx * 13, z: z + f.z * 4 + rz * 13, radius: 2.6, facing, lotId: id });
  });

  const hospitalSpawns = [
    { x: -66, z: 8 }, { x: -62, z: 8 }, { x: -58, z: 8 }, { x: -54, z: 8 },
    { x: -66, z: 11 }, { x: -62, z: 11 }, { x: -58, z: 11 }, { x: -54, z: 11 },
  ];

  // Filler city blocks and beach parks.
  const rand = seeded(1337);
  const fillerModels = ['building.filler.a', 'building.filler.b', 'building.filler.c', 'building.filler.d', 'building.filler.e', 'building.filler.f', 'building.filler.g', 'building.filler.h'];
  const props: PropDef[] = [];
  const used = new Set(['0,0', '-60,0', '60,0', '0,60', '0,-60', ...lotCentres.map(([x, z]) => `${x},${z}`)]);
  let fid = 0;
  for (const bx of BLOCKS) {
    for (const bz of BLOCKS) {
      if (used.has(`${bx},${bz}`)) continue;
      const dist = Math.hypot(bx, bz);
      if (dist < 150) {
        for (const ox of [-11, 11]) {
          for (const oz of [-11, 11]) {
            const x = bx + ox, z = bz + oz;
            const facing: Facing = Math.abs(ox) > 0 && rand() > 0.5 ? (ox > 0 ? 1 : 3) : (oz > 0 ? 0 : 2);
            const h = 8 + Math.floor(rand() * 4) * 5;
            buildings.push({ id: `filler-${fid++}`, kind: 'filler', modelId: fillerModels[Math.floor(rand() * fillerModels.length)] ?? 'building.filler.a', x, z, w: 16, d: 16, h, facing });
          }
        }
      } else {
        for (let k = 0; k < 7; k++) {
          const x = bx + (rand() - 0.5) * 36, z = bz + (rand() - 0.5) * 36;
          if (Math.hypot(x, z) > RING_R - 12) continue;
          props.push({ modelId: `prop.palm.${1 + Math.floor(rand() * 3)}`, x, z, rot: rand() * Math.PI * 2, scale: 2.4 + rand() * 0.8, collider: { w: 0.7, d: 0.7, h: 8 } });
        }
      }
    }
  }
  // Beach palms outside the ring road.
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + rand() * 0.05;
    const r = RING_R + 9 + rand() * 4;
    props.push({ modelId: `prop.palm.${1 + (i % 3)}`, x: Math.cos(a) * r, z: Math.sin(a) * r, rot: rand() * Math.PI * 2, scale: 2.4 + rand() * 0.8, collider: { w: 0.7, d: 0.7, h: 8 } });
  }
  // Street lights along the main avenues.
  for (const c of [-30, 30]) {
    for (let t = -170; t <= 170; t += 34) {
      if (Math.hypot(c + 7.5, t) < RING_R - 8) props.push({ modelId: 'prop.streetlight', x: c + 7.5 * Math.sign(c), z: t, rot: c > 0 ? -Math.PI / 2 : Math.PI / 2, scale: 1, collider: { w: 0.4, d: 0.4, h: 5 } });
    }
  }

  return { islandRadius: ISLAND_R, beachWidth: 12, ringRoadRadius: RING_R, roadWidth: ROAD_W, roads, buildings, lots, pads, props, hospitalSpawns };
}

export const MAP: MapData = buildMap();
