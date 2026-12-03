import type { DeviceType } from '../platform/Platform';

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualitySettings {
  tier: QualityTier;
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowRadius: number;
  antialias: boolean;
  fogFar: number;
  drawDistance: number;
  resolutionScale: number;
}

const TIERS: Record<QualityTier, Omit<QualitySettings, 'tier' | 'pixelRatio' | 'resolutionScale'>> = {
  low: { shadows: false, shadowMapSize: 512, shadowRadius: 30, antialias: false, fogFar: 340, drawDistance: 330 },
  medium: { shadows: true, shadowMapSize: 1024, shadowRadius: 45, antialias: false, fogFar: 480, drawDistance: 480 },
  high: { shadows: true, shadowMapSize: 2048, shadowRadius: 70, antialias: true, fogFar: 650, drawDistance: 650 },
};

/** Picks an initial tier from the platform's system info (not touch detection, §2). */
export function initialTier(device: DeviceType): QualityTier {
  return device === 'desktop' ? 'high' : 'low';
}

export function qualitySettings(tier: QualityTier, resolutionScale = 1): QualitySettings {
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const cap = tier === 'high' ? 2 : tier === 'medium' ? 1.5 : 1;
  return { tier, ...TIERS[tier], pixelRatio: Math.min(dpr, cap) * resolutionScale, resolutionScale };
}

/** FPS probe: steps the tier down when the frame rate stays under the target (§8.5). */
export class FpsProbe {
  private frames = 0;
  private time = 0;
  private lowStreak = 0;
  fps = 60;

  constructor(private readonly target: number, private readonly onDowngrade: () => void) {}

  sample(dt: number): void {
    this.frames++;
    this.time += dt;
    if (this.time < 2) return;
    this.fps = this.frames / this.time;
    this.frames = 0;
    this.time = 0;
    if (this.fps < this.target * 0.8) this.lowStreak++;
    else this.lowStreak = 0;
    if (this.lowStreak >= 3) { this.lowStreak = 0; this.onDowngrade(); }
  }
}
