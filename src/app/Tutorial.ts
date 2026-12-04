import { MAP } from '../content/map';
import type { GameClient } from '../net/GameClient';
import type { Snapshot } from '../net/protocol';
import type { SimEvent } from '../sim/types';
import { defaultWorld } from '../sim/world';
import type { UiStore } from '../ui/store';

export interface ObjectiveTarget { x: number; y: number; z: number; label: string; lotId: string | null }

/** Steps of the contextual tutorial. New players land straight in gameplay (§1.1, P9). */
export const TUTORIAL_STEPS = [
  'Welcome to Heist Duo! Look around with the mouse and move with WASD.',
  'Follow the red marker to an enemy shop.',
  'Stand in the yellow circle at the register to rob the shop.',
  'You have a money bag! Carry it to the BANK in the city centre.',
  'Cash banked! Press B to open Business Management and upgrade your shop.',
] as const;

/** Touch wording for the steps that mention keys. */
const TOUCH_STEPS: Partial<Record<number, string>> = {
  0: 'Welcome to Heist Duo! Drag on the right to look and use the left stick to move.',
  4: 'Cash banked! Tap B to open Business Management and upgrade your shop.',
};

const DONE = TUTORIAL_STEPS.length;

export class Tutorial {
  private step = 0;
  private moved = 0;
  private lastPos: { x: number; z: number } | null = null;
  private synced = false;

  constructor(private readonly client: GameClient, private readonly ui: UiStore) {}

  get done(): boolean { return this.step >= DONE; }

  private advance(to: number): void {
    if (to <= this.step) return;
    this.step = to;
    this.client.sendCommand({ type: 'tutorial', step: to });
    if (to >= DONE) this.ui.toast('Tutorial complete! Rob shops, bank cash, upgrade, defend. Have fun!', 'good');
  }

  update(snap: Snapshot): void {
    const self = snap.self;
    const me = snap.players.find((p) => p.id === this.client.playerId);
    if (!self || !me) return;
    if (!this.synced) { this.synced = true; this.step = Math.max(this.step, self.tutorialStep); }
    if (this.step === 0) {
      if (this.lastPos) this.moved += Math.hypot(me.x - this.lastPos.x, me.z - this.lastPos.z);
      this.lastPos = { x: me.x, z: me.z };
      if (this.moved > 12) this.advance(1);
    }
    if (this.step === 1) {
      const t = this.nearestEnemyShop(snap);
      if (t && Math.hypot(t.x - me.x, t.z - me.z) < 9) this.advance(2);
    }
    if (this.step >= 1 && this.step <= 2 && self.bag > 0) this.advance(3);
    if (this.step === 3 && self.bag === 0 && self.bank > 0) this.advance(4);
    this.ui.set({ tutorial: this.done ? null : (this.ui.state.showTouch ? TOUCH_STEPS[this.step] : undefined) ?? TUTORIAL_STEPS[this.step] ?? null });
  }

  onEvents(events: SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'robbed' && e.robber === this.client.playerId && this.step < 3) this.advance(3);
      if (e.type === 'deposit' && e.player === this.client.playerId && this.step === 3) this.advance(4);
      if (e.type === 'upgrade' && e.player === this.client.playerId) this.advance(DONE);
    }
  }

  onBusinessMenu(): void {
    if (this.step === 4) this.advance(DONE);
  }

  /** Current marker: bag -> bank, tutorial target, or the nearest enemy shop after the tutorial. */
  objective(snap: Snapshot | null): ObjectiveTarget | null {
    if (!snap?.self) return null;
    const me = snap.players.find((p) => p.id === this.client.playerId);
    if (!me || !me.alive) return null;
    if (snap.self.bag > 0) {
      const bank = MAP.pads.find((p) => p.kind === 'bankDeposit');
      return bank ? { x: bank.x, y: 3, z: bank.z, label: 'BANK', lotId: null } : null;
    }
    if (this.step === 0 || this.step === 4) return null;
    const shop = this.nearestEnemyShop(snap);
    return shop ? { x: shop.x, y: 2.5, z: shop.z, label: this.step === 2 ? 'ROB HERE' : shop.label, lotId: shop.lotId } : null;
  }

  private nearestEnemyShop(snap: Snapshot): { x: number; z: number; label: string; lotId: string } | null {
    const me = snap.players.find((p) => p.id === this.client.playerId);
    if (!me) return null;
    let best: { x: number; z: number; label: string; lotId: string } | null = null;
    let bd = Infinity;
    for (const s of snap.shops) {
      if (s.ownerDuo === me.duo || s.cooldown > 0) continue;
      const lot = defaultWorld().lots.find((l) => l.lot.id === s.lotId);
      if (!lot) continue;
      const d = Math.hypot(lot.registerX - me.x, lot.registerZ - me.z);
      if (d < bd) { bd = d; best = { x: lot.registerX, z: lot.registerZ, label: `${s.ownerName}'s shop`, lotId: s.lotId }; }
    }
    return best;
  }
}
