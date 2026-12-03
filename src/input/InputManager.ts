import { CAMERA } from '../content/tuning';
import { DEFAULT_BINDINGS, type Action } from './actions';

export interface LookDelta { dx: number; dy: number }

/**
 * Collects keyboard/mouse and touch into action states. Edge-triggered actions are queued so
 * presses between input ticks are never lost.
 */
export class InputManager {
  bindings: Record<Action, string[]> = structuredClone(DEFAULT_BINDINGS);
  private readonly down = new Set<string>();
  private readonly pressedQueue = new Set<Action>();
  private look: LookDelta = { dx: 0, dy: 0 };
  /** Analog move from the touch joystick (-1..1). */
  touchMove = { x: 0, y: 0 };
  readonly touchHeld = new Set<Action>();
  sensitivity = 1;
  invertY = false;
  enabled = true;
  pointerLocked = false;
  private readonly cleanup: (() => void)[] = [];

  constructor(private readonly element: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, target: Window | HTMLElement = window) => {
      target.addEventListener(t, f as EventListener, { passive: false });
      this.cleanup.push(() => target.removeEventListener(t, f as EventListener));
    };
    on('keydown', (e) => {
      if (isTyping(e)) return;
      if (!this.down.has(e.code)) this.onPress(e.code);
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
    });
    on('keyup', (e) => this.down.delete(e.code));
    on('blur', () => this.down.clear());
    on('mousedown', (e) => {
      const code = `Mouse${e.button}`;
      if (!this.pointerLocked) return;
      if (!this.down.has(code)) this.onPress(code);
      this.down.add(code);
    });
    on('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    on('mousemove', (e) => {
      if (!this.pointerLocked || !this.enabled) return;
      const s = CAMERA.mouseSensitivity * this.sensitivity;
      this.look.dx += e.movementX * s;
      this.look.dy += e.movementY * s * (this.invertY ? -1 : 1);
    });
    on('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === this.element; });
  }

  requestPointerLock(): void {
    try { void (this.element.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => undefined); } catch { /* not allowed */ }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private onPress(code: string): void {
    if (!this.enabled && code !== 'Escape') return;
    for (const [action, codes] of Object.entries(this.bindings) as [Action, string[]][]) if (codes.includes(code)) this.pressedQueue.add(action);
  }

  /** Touch UI calls these. */
  touchPress(a: Action): void { this.pressedQueue.add(a); }
  touchLook(dx: number, dy: number): void {
    const s = CAMERA.touchSensitivity * this.sensitivity;
    this.look.dx += dx * s;
    this.look.dy += dy * s * (this.invertY ? -1 : 1);
  }

  held(a: Action): boolean {
    if (!this.enabled) return false;
    if (this.touchHeld.has(a)) return true;
    return this.bindings[a].some((c) => this.down.has(c));
  }

  /** Consumes an edge-triggered press. */
  consume(a: Action): boolean {
    const had = this.pressedQueue.has(a);
    this.pressedQueue.delete(a);
    return had;
  }

  peekPressed(a: Action): boolean { return this.pressedQueue.has(a); }

  takeLook(): LookDelta {
    const l = this.look;
    this.look = { dx: 0, dy: 0 };
    return l;
  }

  moveAxes(): { forward: number; right: number } {
    let f = (this.held('forward') ? 1 : 0) - (this.held('back') ? 1 : 0);
    let r = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    if (this.touchMove.x !== 0 || this.touchMove.y !== 0) { f = -this.touchMove.y; r = this.touchMove.x; }
    return { forward: f, right: r };
  }

  dispose(): void { this.cleanup.forEach((c) => c()); }
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
