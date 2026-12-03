import { MAP } from '../../content/map';

/** Road graph for bots: nodes at grid intersections plus ring-road points (§6 P6). */
export interface NavNode { id: number; x: number; z: number; links: number[] }

const LINES = [-150, -90, -30, 30, 90, 150];

function buildGraph(): NavNode[] {
  const nodes: NavNode[] = [];
  const index = new Map<string, number>();
  const limit = MAP.ringRoadRadius - 2;
  for (const x of LINES) for (const z of LINES) {
    if (Math.hypot(x, z) > limit) continue;
    index.set(`${x},${z}`, nodes.length);
    nodes.push({ id: nodes.length, x, z, links: [] });
  }
  const link = (a: number, b: number) => {
    const na = nodes[a], nb = nodes[b];
    if (!na || !nb || na.links.includes(b)) return;
    na.links.push(b); nb.links.push(a);
  };
  for (const n of [...nodes]) {
    const i = LINES.indexOf(n.x), j = LINES.indexOf(n.z);
    const right = LINES[i + 1], down = LINES[j + 1];
    if (right !== undefined) { const k = index.get(`${right},${n.z}`); if (k !== undefined) link(n.id, k); }
    if (down !== undefined) { const k = index.get(`${n.x},${down}`); if (k !== undefined) link(n.id, k); }
  }
  return nodes;
}

export const NAV: readonly NavNode[] = buildGraph();

export function nearestNode(x: number, z: number): NavNode {
  let best = NAV[0];
  let bd = Infinity;
  for (const n of NAV) {
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bd) { bd = d; best = n; }
  }
  if (!best) throw new Error('empty nav graph');
  return best;
}

/** A* over the road graph. Returns node positions from start to goal. */
export function findPath(fromX: number, fromZ: number, toX: number, toZ: number): { x: number; z: number }[] {
  const start = nearestNode(fromX, fromZ), goal = nearestNode(toX, toZ);
  const open = new Set([start.id]);
  const came = new Map<number, number>();
  const g = new Map([[start.id, 0]]);
  const h = (n: NavNode) => Math.abs(n.x - goal.x) + Math.abs(n.z - goal.z);
  const f = new Map([[start.id, h(start)]]);
  while (open.size) {
    let cur = -1, cf = Infinity;
    for (const id of open) { const v = f.get(id) ?? Infinity; if (v < cf) { cf = v; cur = id; } }
    if (cur === goal.id) break;
    open.delete(cur);
    const cn = NAV[cur];
    if (!cn) break;
    for (const nb of cn.links) {
      const nn = NAV[nb];
      if (!nn) continue;
      const tg = (g.get(cur) ?? Infinity) + Math.abs(nn.x - cn.x) + Math.abs(nn.z - cn.z);
      if (tg < (g.get(nb) ?? Infinity)) { came.set(nb, cur); g.set(nb, tg); f.set(nb, tg + h(nn)); open.add(nb); }
    }
  }
  const path: { x: number; z: number }[] = [];
  let c: number | undefined = goal.id;
  while (c !== undefined) {
    const n: NavNode | undefined = NAV[c];
    if (n) path.unshift({ x: n.x, z: n.z });
    if (c === start.id) break;
    c = came.get(c);
  }
  return path;
}
