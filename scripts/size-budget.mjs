// Fails the build when the output exceeds the CrazyGames budgets (§2, §8.5).
// Initial download = everything except assets the manifest marks `lazy` (loaded after gameplayStart).
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(process.argv[2] ?? 'dist');
const LIMITS = { totalBytes: 250 * 1024 * 1024, files: 1500, initialHard: 50 * 1024 * 1024, initialTarget: 20 * 1024 * 1024 };

const manifest = fs.readFileSync('src/content/assets.manifest.ts', 'utf8');
// Lazy model files: lines with `lazy: true` and a .glb url.
const lazy = new Set([...manifest.matchAll(/'([\w-]+\.glb)'[^\n]*lazy: true/g)].map((m) => m[1]));
// Files referenced by both lazy and non-lazy entries count as initial.
for (const m of manifest.matchAll(/'([\w-]+\.glb)'(?![^\n]*lazy: true)/g)) lazy.delete(m[1]);

let total = 0, initial = 0, files = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    const size = fs.statSync(p).size;
    total += size; files++;
    if (!lazy.has(e.name)) initial += size;
  }
};
walk(DIST);
// Absolute paths break on CrazyGames: check index.html references.
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const absolute = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);

const mb = (b) => `${(b / 1024 / 1024).toFixed(2)} MB`;
console.log(`[size] files ${files} / ${LIMITS.files}, total ${mb(total)}, initial download ${mb(initial)} (target ${mb(LIMITS.initialTarget)}, hard ${mb(LIMITS.initialHard)}), lazy files ${lazy.size}`);
const errors = [];
if (files > LIMITS.files) errors.push('too many files');
if (total > LIMITS.totalBytes) errors.push('total size over 250 MB');
if (initial > LIMITS.initialHard) errors.push('initial download over 50 MB');
if (absolute.length) errors.push(`absolute paths in index.html: ${absolute.join(', ')}`);
if (initial > LIMITS.initialTarget) console.warn('[size] WARNING: initial download over the 20 MB mobile homepage target');
fs.writeFileSync(path.join(DIST, 'size-report.json'), JSON.stringify({ files, total, initial, lazy: [...lazy] }, null, 1));
if (errors.length) { console.error('[size] FAIL:', errors.join('; ')); process.exit(1); }
