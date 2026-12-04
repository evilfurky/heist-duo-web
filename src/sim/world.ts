import { CHARACTER } from '../content/tuning';
import { MAP, facingDir, type Facing, type LotDef, type MapData, type PadDef } from '../content/map';

/** Axis-aligned box from y=bottom to y=top. Static world geometry. */
export interface Collider { minX: number; maxX: number; minZ: number; maxZ: number; bottom: number; top: number }

export interface LotGeometry {
  lot: LotDef;
  /** Register floor circle (robbery spot). */
  registerX: number; registerZ: number; registerRadius: number;
  /** Door position (outside, in front of the gap). */
  doorX: number; doorZ: number;
  /** Approach point on the road in front of the shop. */
  approachX: number; approachZ: number;
}

const SHOP_SIZE = 12;
const WALL = 0.6;
const SHOP_WALL_H = 6;
/** Shop models are fitted up to 13 m wide on a 12 m lot, and stand up to about 9 m tall. */
const SHOP_VISUAL_OVERHANG = 0.5;
const SHOP_CAMERA_TOP = 9;
export const REGISTER_RADIUS = 1.8;
const CELL = 16;

function footprint(x: number, z: number, w: number, d: number, f: Facing): [number, number, number, number] {
  const sw = f === 1 || f === 3 ? d : w;
  const sd = f === 1 || f === 3 ? w : d;
  return [x - sw / 2, x + sw / 2, z - sd / 2, z + sd / 2];
}

/** Builds wall colliders for a lot's shop in local space (front = +Z) and rotates them to the lot's facing. */
function shopWalls(lot: LotDef): Collider[] {
  const h = SHOP_SIZE / 2;
  const local: [number, number, number, number][] = [
    [-h, h, -h, -h + WALL], // back
    [-h, -h + WALL, -h, h], // left
    [h - WALL, h, -h, h], // right
    // The front stays open: shop models have different door layouts per level.
  ];
  const out: Collider[] = [];
  for (const [x0, x1, z0, z1] of local) {
    const corners = [rotateLocal(x0, z0, lot.facing), rotateLocal(x1, z1, lot.facing)];
    const [a, b] = corners as [[number, number], [number, number]];
    out.push({ minX: lot.x + Math.min(a[0], b[0]), maxX: lot.x + Math.max(a[0], b[0]), minZ: lot.z + Math.min(a[1], b[1]), maxZ: lot.z + Math.max(a[1], b[1]), bottom: 0, top: SHOP_WALL_H });
  }
  // Roof slab so the shop reads as a building from inside the collision world (blocks shots from above).
  out.push({ minX: lot.x - h, maxX: lot.x + h, minZ: lot.z - h, maxZ: lot.z + h, bottom: SHOP_WALL_H - 0.4, top: SHOP_WALL_H });
  return out;
}

/** Rotates a local point (front = +Z) to world orientation for a facing. */
export function rotateLocal(x: number, z: number, f: Facing): [number, number] {
  switch (f) {
    case 0: return [x, z];
    case 1: return [z, -x];
    case 2: return [-x, -z];
    case 3: return [-z, x];
  }
}

export class CollisionWorld {
  readonly colliders: Collider[] = [];
  readonly lots: LotGeometry[] = [];
  /**
   * Camera-only volumes: each shop's whole visual box. The fronts are open for walking, so without
   * these the third-person camera can swing through the open front into a shop's interior.
   */
  readonly cameraVolumes: Collider[] = [];
  readonly pads: PadDef[];
  private readonly grid = new Map<string, number[]>();

  constructor(readonly map: MapData = MAP) {
    for (const b of map.buildings) {
      const [minX, maxX, minZ, maxZ] = footprint(b.x, b.z, b.w, b.d, b.facing);
      this.add({ minX, maxX, minZ, maxZ, bottom: 0, top: b.h });
    }
    for (const p of map.props) {
      if (!p.collider) continue;
      const c = p.collider;
      this.add({ minX: p.x - c.w / 2, maxX: p.x + c.w / 2, minZ: p.z - c.d / 2, maxZ: p.z + c.d / 2, bottom: 0, top: c.h });
    }
    for (const lot of map.lots) {
      shopWalls(lot).forEach((c) => this.add(c));
      const v = SHOP_SIZE / 2 + SHOP_VISUAL_OVERHANG;
      this.cameraVolumes.push({ minX: lot.x - v, maxX: lot.x + v, minZ: lot.z - v, maxZ: lot.z + v, bottom: 0, top: SHOP_CAMERA_TOP });
      const f = facingDir(lot.facing);
      const h = SHOP_SIZE / 2;
      this.lots.push({
        lot,
        registerX: lot.x - f.x * (h - 3), registerZ: lot.z - f.z * (h - 3), registerRadius: REGISTER_RADIUS,
        doorX: lot.x + f.x * (h + 1.5), doorZ: lot.z + f.z * (h + 1.5),
        approachX: lot.x + f.x * (h + 12), approachZ: lot.z + f.z * (h + 12),
      });
    }
    this.pads = map.pads;
  }

  private add(c: Collider): void {
    const idx = this.colliders.push(c) - 1;
    for (let gx = Math.floor(c.minX / CELL); gx <= Math.floor(c.maxX / CELL); gx++) {
      for (let gz = Math.floor(c.minZ / CELL); gz <= Math.floor(c.maxZ / CELL); gz++) {
        const key = `${gx},${gz}`;
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, (list = []));
        list.push(idx);
      }
    }
  }

  private readonly scratch = new Set<number>();
  /** Colliders whose cells overlap the given square. */
  query(x: number, z: number, r: number): Collider[] {
    this.scratch.clear();
    const out: Collider[] = [];
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
      for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
        const list = this.grid.get(`${gx},${gz}`);
        if (!list) continue;
        for (const i of list) {
          if (this.scratch.has(i)) continue;
          this.scratch.add(i);
          const c = this.colliders[i];
          if (c) out.push(c);
        }
      }
    }
    return out;
  }

  /** Highest walkable surface under the circle that the feet can step onto. */
  groundHeight(x: number, z: number, r: number, feetY: number): number {
    let g = 0;
    for (const c of this.query(x, z, r)) {
      if (c.top > feetY + CHARACTER.stepHeight || c.top <= g) continue;
      if (x + r * 0.5 > c.minX && x - r * 0.5 < c.maxX && z + r * 0.5 > c.minZ && z - r * 0.5 < c.maxZ) g = c.top;
    }
    return g;
  }

  /**
   * Pushes a vertical cylinder (circle at feet height `feetY`, height `height`) out of colliders.
   * Returns true if a collision happened. Writes the result into `out`.
   */
  resolveCircle(x: number, z: number, r: number, feetY: number, height: number, out: { x: number; z: number; nx: number; nz: number }): boolean {
    let hit = false;
    out.nx = 0; out.nz = 0;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const c of this.query(x, z, r)) {
        if (c.top <= feetY + CHARACTER.stepHeight || c.bottom >= feetY + height) continue;
        const cx = x < c.minX ? c.minX : x > c.maxX ? c.maxX : x;
        const cz = z < c.minZ ? c.minZ : z > c.maxZ ? c.maxZ : z;
        let dx = x - cx, dz = z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          dx /= d; dz /= d;
          x = cx + dx * r; z = cz + dz * r;
        } else {
          // Centre inside the box: push out along the shallowest axis.
          const pen = [x - c.minX, c.maxX - x, z - c.minZ, c.maxZ - z];
          const m = Math.min(...pen);
          if (m === pen[0]) { x = c.minX - r; dx = -1; dz = 0; } else if (m === pen[1]) { x = c.maxX + r; dx = 1; dz = 0; } else if (m === pen[2]) { z = c.minZ - r; dx = 0; dz = -1; } else { z = c.maxZ + r; dx = 0; dz = 1; }
        }
        out.nx += dx; out.nz += dz;
        hit = moved = true;
      }
      if (!moved) break;
    }
    out.x = x; out.z = z;
    return hit;
  }

  /** Ray vs static world (boxes and ground plane). Returns hit distance or Infinity. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): number {
    let best = maxDist;
    if (dy < -1e-6) { const t = -oy / dy; if (t >= 0 && t < best) best = t; }
    // Walk the grid cells along the ray coarsely: query a bounding square of the segment.
    const ex = ox + dx * best, ez = oz + dz * best;
    const midX = (ox + ex) / 2, midZ = (oz + ez) / 2;
    const half = Math.max(Math.abs(ex - ox), Math.abs(ez - oz)) / 2 + 1;
    for (const c of this.query(midX, midZ, half)) {
      const t = rayBox(ox, oy, oz, dx, dy, dz, c.minX, c.bottom, c.minZ, c.maxX, c.top, c.maxZ);
      if (t >= 0 && t < best) best = t;
    }
    return best < maxDist ? best : Infinity;
  }

  /** True if line of sight between two points is clear of static geometry. */
  lineOfSight(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return true;
    return this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.05) === Infinity;
  }
}

/** Slab method. Returns entry distance (or 0 if inside) or -1 on miss. */
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number {
  let tmin = -Infinity, tmax = Infinity;
  const axes: [number, number, number, number][] = [[ox, dx, minX, maxX], [oy, dy, minY, maxY], [oz, dz, minZ, maxZ]];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return -1;
    } else {
      let t1 = (lo - o) / d, t2 = (hi - o) / d;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  if (tmax < 0) return -1;
  return tmin < 0 ? 0 : tmin;
}

let shared: CollisionWorld | null = null;
/** Lazily built shared world for the default map. */
export function defaultWorld(): CollisionWorld {
  return (shared ??= new CollisionWorld());
}
