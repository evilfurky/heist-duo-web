import type { Snapshot } from '../net/protocol';

export type MenuId = 'none' | 'pause' | 'settings' | 'business' | 'gunshop' | 'vehicles' | 'coop' | 'parking';

export interface Toast { id: number; text: string; kind: 'info' | 'good' | 'bad' | 'cash'; at: number }
export interface Popup { id: number; title: string; subtitle: string; score: string; kind: 'kill' | 'death' | 'rob' | 'robbed'; at: number }

export interface KillFeedEntry { id: number; killer: string; victim: string; weapon: string; mine: 'kill' | 'death' | 'ally' | 'other'; at: number }
/** Where a hit on you came from, as a world-space angle (same convention as camera yaw). */
export interface HurtMark { id: number; angle: number; at: number }

export interface SettingsState {
  sfxVolume: number; musicVolume: number; sensitivity: number; invertY: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high'; resolutionScale: number; shake: number; showFps: boolean;
  /** Custom key bindings (action -> key codes); undefined = defaults. */
  bindings?: Record<string, string[]>;
}

export interface UiState {
  snap: Snapshot | null;
  myId: number;
  menu: MenuId;
  toasts: Toast[];
  popup: Popup | null;
  prompt: string | null;
  objective: { text: string; x: number; y: number; onScreen: boolean; angle: number } | null;
  tutorial: string | null;
  showTouch: boolean;
  pointerLocked: boolean;
  fps: number;
  netInfo: string;
  roomLabel: string;
  settings: SettingsState;
  cameraYaw: number;
  /** 0 none, 1 hit, 2 headshot, 3 kill. */
  crosshairHit: number;
  /** Crosshair arm offset from centre in px, from the current spread. */
  crosshairGap: number;
  killFeed: KillFeedEntry[];
  hurtMarks: HurtMark[];
  /** performance.now() of the last hit you took (screen flash). */
  hurtAt: number;
  ended: string | null;
  loading: string | null;
  coopLink: string;
  isHost: boolean;
  padId: string | null;
}

type Listener = () => void;

/** Tiny observable store between the game loop and the Preact UI (UI reads, sends commands). */
export class UiStore {
  private s: UiState;
  private readonly listeners = new Set<Listener>();
  private toastId = 1;
  private dirty = false;

  constructor(initial: UiState) { this.s = initial; }

  get state(): UiState { return this.s; }

  set(patch: Partial<UiState>): void {
    this.s = { ...this.s, ...patch };
    this.dirty = true;
  }

  /** Flush at most once per animation frame. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.listeners.forEach((l) => l());
  }

  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }

  toast(text: string, kind: Toast['kind'] = 'info'): void {
    const t = { id: this.toastId++, text, kind, at: performance.now() };
    this.set({ toasts: [...this.s.toasts.slice(-4), t] });
  }

  killFeedPush(e: Omit<KillFeedEntry, 'id' | 'at'>): void {
    this.set({ killFeed: [...this.s.killFeed.slice(-4), { ...e, id: this.toastId++, at: performance.now() }] });
  }

  hurt(angle: number): void {
    const now = performance.now();
    this.set({ hurtAt: now, hurtMarks: [...this.s.hurtMarks.filter((m) => now - m.at < 1200).slice(-3), { id: this.toastId++, angle, at: now }] });
  }

  popupShow(p: Omit<Popup, 'id' | 'at'>): void {
    this.set({ popup: { ...p, id: this.toastId++, at: performance.now() } });
  }

  expire(now: number): void {
    const toasts = this.s.toasts.filter((t) => now - t.at < 4200);
    if (toasts.length !== this.s.toasts.length) this.set({ toasts });
    if (this.s.popup && now - this.s.popup.at > 2800) this.set({ popup: null });
    const feed = this.s.killFeed.filter((k) => now - k.at < 6000);
    if (feed.length !== this.s.killFeed.length) this.set({ killFeed: feed });
    const marks = this.s.hurtMarks.filter((m) => now - m.at < 1200);
    if (marks.length !== this.s.hurtMarks.length) this.set({ hurtMarks: marks });
  }
}
