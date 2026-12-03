import * as THREE from 'three';

/** Canvas-rendered text for signs and name tags. */
export function textTexture(text: string, opts: { font?: string; color?: string; bg?: string; stroke?: string; width?: number; height?: number; radius?: number } = {}): THREE.CanvasTexture {
  const w = opts.width ?? 256, h = opts.height ?? 64;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2d canvas unavailable');
  if (opts.bg) {
    g.fillStyle = opts.bg;
    const r = opts.radius ?? 14;
    g.beginPath();
    g.roundRect(2, 2, w - 4, h - 4, r);
    g.fill();
  }
  g.font = opts.font ?? `800 ${Math.floor(h * 0.55)}px "Baloo 2", "Trebuchet MS", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (opts.stroke) { g.lineWidth = h * 0.1; g.strokeStyle = opts.stroke; g.strokeText(text, w / 2, h / 2 + 2); }
  g.fillStyle = opts.color ?? '#fff';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function textSprite(text: string, worldHeight: number, opts: Parameters<typeof textTexture>[1] = {}): THREE.Sprite {
  const tex = textTexture(text, opts);
  const mat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
  const s = new THREE.Sprite(mat);
  const aspect = (opts.width ?? 256) / (opts.height ?? 64);
  s.scale.set(worldHeight * aspect, worldHeight, 1);
  return s;
}

export function updateTextSprite(s: THREE.Sprite, text: string, opts: Parameters<typeof textTexture>[1] = {}): void {
  const mat = s.material;
  mat.map?.dispose();
  mat.map = textTexture(text, opts);
  mat.needsUpdate = true;
}

/** Plane with text, for building signs. */
export function signMesh(text: string, w: number, h: number, opts: Parameters<typeof textTexture>[1] = {}): THREE.Mesh {
  const tex = textTexture(text, { width: 512, height: Math.round((512 * h) / w), ...opts });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  return m;
}
