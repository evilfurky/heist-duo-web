import { CAMERA, CHARACTER, SIM } from '../content/tuning';
import { ECONOMY } from '../content/economy';
import { MAP } from '../content/map';
import { VEHICLE_RULES, VEHICLES } from '../content/vehicles';
import { COMBAT, WEAPONS } from '../content/weapons';
import type { AudioEngine } from '../audio/AudioEngine';
import type { InputManager } from '../input/InputManager';
import type { GameClient } from '../net/GameClient';
import type { Snapshot } from '../net/protocol';
import type { Platform } from '../platform/Platform';
import type { Renderer } from '../render/Renderer';
import { FpsProbe, type QualityTier } from '../render/quality';
import { BTN, type InputFrame, type SimEvent } from '../sim/types';
import type { UiStore } from '../ui/store';
import { Tutorial } from './Tutorial';

const money = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;

/** Client-side game loop: input sampling at the input rate, rendering, UI view-model, audio. */
export class Game {
  private seq = 0;
  private inputAcc = 0;
  private last = performance.now();
  private running = true;
  private readonly probe: FpsProbe;
  private readonly tutorial: Tutorial;
  private padInside: string | null = null;
  private hitFlash = 0;
  private hitKind = 0;
  private uiAcc = 0;
  private started = false;
  onFrame: ((dt: number) => void) | null = null;
  onGameplayStart: (() => void) | null = null;

  constructor(
    private readonly client: GameClient,
    private readonly renderer: Renderer,
    private readonly input: InputManager,
    private readonly ui: UiStore,
    private readonly audio: AudioEngine,
    private readonly platform: Platform,
    autoQuality: boolean,
  ) {
    this.probe = new FpsProbe(platform.systemInfo().device === 'desktop' ? 60 : 30, () => {
      if (!autoQuality || this.ui.state.settings.quality !== 'auto') return;
      const order: QualityTier[] = ['high', 'medium', 'low'];
      const i = order.indexOf(this.renderer.quality.tier);
      const next = order[i + 1];
      if (next) { this.renderer.setQuality(next); this.ui.toast(`Graphics lowered to ${next} for smoother play`); }
    });
    this.tutorial = new Tutorial(client, ui);
    client.events.on((e) => this.onEvents(e));
    client.ended.on((reason) => this.ui.set({ ended: reason }));
  }

  start(): void {
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  stop(): void { this.running = false; }

  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.onFrame?.(dt);

    // Camera look.
    const look = this.input.takeLook();
    this.renderer.rig.rotate(look.dx, look.dy);

    this.handleUiKeys();

    this.inputAcc += dt;
    const step = 1 / SIM.inputHz;
    while (this.inputAcc >= step) {
      this.inputAcc -= step;
      this.sendInput();
    }

    const view = this.client.view(now);
    if (view) {
      if (!this.started) {
        this.started = true;
        const me0 = view.players.find((p) => p.local);
        if (me0) this.renderer.rig.yaw = me0.yaw;
        this.onGameplayStart?.();
      }
      this.renderer.render(view, dt);
      this.probe.sample(dt);
      const me = view.players.find((p) => p.local);
      const veh = me && me.veh >= 0 ? view.vehicles.find((v) => v.id === me.veh) : undefined;
      this.audio.setEngine(!!veh && me?.seat === 0, veh?.speed ?? 0);
    }
    this.uiAcc += dt;
    if (this.uiAcc > 0.1) { this.uiAcc = 0; this.updateUi(); }
    this.updateObjective();
    this.ui.expire(now);
    this.ui.flush();
  }

  private menuOpen(): boolean {
    return this.ui.state.menu !== 'none';
  }

  private sendInput(): void {
    const snap = this.client.latest();
    const me = snap?.players.find((p) => p.id === this.client.playerId);
    const rig = this.renderer.rig;
    const frozen = this.menuOpen();
    const { forward, right } = frozen ? { forward: 0, right: 0 } : this.input.moveAxes();
    let buttons = 0;
    if (!frozen) {
      if (this.input.held('sprint')) buttons |= BTN.sprint;
      if (this.input.held('jump') || this.input.consume('jump')) buttons |= BTN.jump;
      if (this.input.held('fire')) buttons |= BTN.fire;
      if (this.input.held('aim')) buttons |= BTN.aim;
      if (this.input.consume('fire')) buttons |= BTN.fire;
      if (this.input.consume('reload')) buttons |= BTN.reload;
      if (this.input.consume('interact')) buttons |= BTN.interact;
      if (this.input.consume('withdraw')) buttons |= BTN.withdraw;
    }
    // Aim from the character's eye towards what the crosshair covers.
    let aimYaw = rig.yaw, aimPitch = -rig.pitch;
    if (me) {
      const weapon = snap?.self?.weapons[snap.self.equipped];
      const range = weapon ? WEAPONS[weapon].range : 60;
      const p = rig.aimPoint(range + CAMERA.distance);
      const ex = me.x, ey = me.y + 1.55, ez = me.z;
      const dx = p.x - ex, dy = p.y - ey, dz = p.z - ez;
      aimYaw = Math.atan2(dx, dz);
      aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    const f: InputFrame = { seq: ++this.seq, forward, right, yaw: rig.yaw, pitch: rig.pitch, aimYaw, aimPitch, buttons };
    this.client.sendInput(f);
    rig.aiming = (buttons & BTN.aim) !== 0 && !!me?.alive && me.veh < 0;
  }

  private handleUiKeys(): void {
    const i = this.input;
    if (i.consume('pause')) {
      if (this.menuOpen()) this.closeMenu();
      else { this.ui.set({ menu: 'pause' }); i.exitPointerLock(); }
    }
    if (i.consume('business')) {
      if (this.ui.state.menu === 'business') this.closeMenu();
      else { this.ui.set({ menu: 'business' }); i.exitPointerLock(); this.tutorial.onBusinessMenu(); }
    }
    if (i.consume('callCar')) this.client.sendCommand({ type: 'callCar' });
    if (i.consume('ping')) this.client.sendCommand({ type: 'ping', kind: 'here' });
    (['slot1', 'slot2', 'slot3', 'slot4'] as const).forEach((a, idx) => { if (i.consume(a)) this.client.sendCommand({ type: 'equip', slot: idx }); });
  }

  closeMenu(): void {
    this.ui.set({ menu: 'none' });
    if (!this.ui.state.showTouch) this.input.requestPointerLock();
  }

  /** View-model for the HUD, at ~10 Hz. */
  private updateUi(): void {
    const snap = this.client.latest();
    if (!snap) return;
    const me = snap.players.find((p) => p.id === this.client.playerId);
    const patch: Partial<typeof this.ui.state> = {
      snap, myId: this.client.playerId, fps: this.probe.fps, pointerLocked: this.input.pointerLocked, cameraYaw: this.renderer.rig.yaw,
      crosshairHit: this.hitFlashActive() ? this.hitKind : 0,
      crosshairGap: this.crosshairGap(snap),
    };
    if (me) {
      patch.prompt = this.promptFor(snap, me);
      this.updatePads(snap, me);
    }
    this.tutorial.update(snap);
    this.ui.set(patch);
  }

  private hitFlashActive(): boolean { return this.hitFlash > performance.now(); }

  /** Crosshair arm offset in px matching the server's spread cone for the current state. */
  private crosshairGap(snap: Snapshot): number {
    const self = snap.self;
    const me = snap.players.find((p) => p.id === this.client.playerId);
    const w = self ? self.weapons[self.equipped] : undefined;
    if (!w || !me) return 6;
    let spread = WEAPONS[w].spread * (1 + (COMBAT.moveSpreadMul - 1) * Math.min(1, me.moving / CHARACTER.walkSpeed));
    if (me.y > 0.3 && me.veh < 0) spread *= COMBAT.airSpreadMul;
    if (this.renderer.rig.aiming) spread *= COMBAT.aimSpreadMul;
    const cam = this.renderer.camera;
    const halfH = (this.renderer.canvasHeight() / 2) / Math.tan((cam.fov * Math.PI) / 360);
    return Math.max(3, Math.min(60, Math.tan(spread) * halfH));
  }

  private promptFor(snap: Snapshot, me: Snapshot['players'][number]): string | null {
    if (!me.alive) return null;
    if (me.veh >= 0) return me.seat === 0 ? 'E: exit car · W/S drive · A/D steer · Space handbrake' : 'E: exit car · you can shoot from the passenger seat';
    for (const v of snap.vehicles) {
      if (v.wrecked) continue;
      const d = Math.hypot(v.x - me.x, v.z - me.z);
      if (d < VEHICLE_RULES.enterRadius + VEHICLES[v.kind].length / 2) {
        const free = v.seats.indexOf(-1);
        if (free >= 0) return `E: ${free === 0 ? 'drive' : 'ride in'} ${VEHICLES[v.kind].name}`;
      }
    }
    const bank = MAP.pads.find((p) => p.kind === 'bankDeposit');
    if (bank && Math.hypot(bank.x - me.x, bank.z - me.z) < ECONOMY.bankWithdrawRadius && (snap.self?.bank ?? 0) > 0) return `F: withdraw ${money(Math.min(ECONOMY.withdrawStep, snap.self?.bank ?? 0))} cash`;
    return null;
  }

  /** Walk-on pads open their menus (instead of key presses, §1.1). */
  private updatePads(snap: Snapshot, me: Snapshot['players'][number]): void {
    let inside: string | null = null;
    if (me.alive && me.veh < 0) {
      for (const pad of MAP.pads) {
        if (pad.kind === 'bankDeposit') continue;
        if (pad.kind === 'parking' && snap.shops.find((s) => s.lotId === pad.lotId)?.owner !== me.id) continue;
        if (Math.hypot(pad.x - me.x, pad.z - me.z) < pad.radius) { inside = pad.id; break; }
      }
    }
    if (inside !== this.padInside) {
      this.padInside = inside;
      const pad = MAP.pads.find((p) => p.id === inside);
      if (pad) {
        const menu = pad.kind === 'gunShop' ? 'gunshop' : pad.kind === 'vehicleShop' ? 'vehicles' : 'parking';
        this.ui.set({ menu, padId: pad.id });
        this.input.exitPointerLock();
      } else if (['gunshop', 'vehicles', 'parking'].includes(this.ui.state.menu)) {
        this.ui.set({ menu: 'none', padId: null });
      }
    }
  }

  private updateObjective(): void {
    const target = this.tutorial.objective(this.client.latest());
    this.renderer.highlightLotId = target?.lotId ?? null;
    if (!target) { if (this.ui.state.objective) this.ui.set({ objective: null }); return; }
    const p = this.renderer.project(target.x, target.y, target.z);
    const w = innerWidth, h = innerHeight;
    if (p && p.x > 30 && p.x < w - 30 && p.y > 60 && p.y < h - 60) {
      this.ui.set({ objective: { text: target.label, x: p.x, y: p.y, onScreen: true, angle: 0 } });
    } else {
      // Edge arrow pointing towards the objective.
      const cam = this.renderer.camera.position;
      const yaw = this.renderer.rig.yaw;
      const dx = target.x - cam.x, dz = target.z - cam.z;
      const f = dx * Math.sin(yaw) + dz * Math.cos(yaw);
      const r = -dx * Math.cos(yaw) + dz * Math.sin(yaw);
      const ang = Math.atan2(r, f);
      const x = w / 2 + Math.sin(ang) * (w / 2 - 40), y = h / 2 - Math.cos(ang) * (h / 2 - 60);
      this.ui.set({ objective: { text: target.label, x, y, onScreen: false, angle: ang - Math.PI / 2 } });
    }
  }

  private onEvents(events: SimEvent[]): void {
    this.renderer.onEvents(events);
    this.tutorial.onEvents(events);
    const me = this.client.playerId;
    const snap = this.client.latest();
    const name = (id: number) => snap?.players.find((p) => p.id === id)?.name ?? 'Someone';
    const self = snap?.self;
    for (const e of events) {
      switch (e.type) {
        case 'shot': {
          const sp = snap?.players.find((p) => p.id === e.shooter);
          const meP = snap?.players.find((p) => p.id === me);
          const d = sp && meP ? Math.hypot(sp.x - meP.x, sp.z - meP.z) : 0;
          if (d < 70) this.audio.play(`sfx.gunshot.${e.weapon}`, e.shooter === me ? 0.8 : Math.max(0.08, 0.6 - d / 120));
          break;
        }
        case 'damage':
          if (e.attacker === me) {
            this.audio.play('sfx.hit', 0.6, e.headshot ? 1.4 : 1);
            this.hitFlash = performance.now() + 140;
            this.hitKind = Math.max(e.headshot ? 2 : 1, this.hitFlashActive() ? this.hitKind : 0);
          }
          if (e.target === me) {
            const atk = snap?.players.find((p) => p.id === e.attacker);
            const meP = snap?.players.find((p) => p.id === me);
            if (atk && meP) this.ui.hurt(Math.atan2(atk.x - meP.x, atk.z - meP.z));
            this.audio.play('sfx.hit', 0.35, 0.6);
          }
          break;
        case 'kill': {
          {
            const myDuo = snap?.players.find((p) => p.id === me)?.duo;
            const kDuo = snap?.players.find((p) => p.id === e.killer)?.duo;
            const mine = e.killer === me && e.victim !== me ? 'kill' : e.victim === me ? 'death' : kDuo === myDuo ? 'ally' : 'other';
            const weapon = e.weapon === 'vehicle' ? 'car' : e.weapon === 'fall' ? 'fall' : WEAPONS[e.weapon].name;
            this.ui.killFeedPush({ killer: e.weapon === 'fall' ? '' : name(e.killer), victim: name(e.victim), weapon, mine });
          }
          if (e.killer === me && e.victim !== me) {
            this.hitFlash = performance.now() + 260;
            this.hitKind = 3;
            const s = self?.h2h[e.victim] ?? [1, 0];
            this.ui.popupShow({ kind: 'kill', title: 'TAKEDOWN', subtitle: `You took down ${name(e.victim)}`, score: `You ${s[0]} - ${s[1]} ${name(e.victim)}` });
            this.audio.play('sfx.kill');
          } else if (e.victim === me) {
            const s = e.killer !== me ? self?.h2h[e.killer] ?? [0, 1] : [0, 0];
            this.ui.popupShow({ kind: 'death', title: 'WASTED', subtitle: e.killer !== me ? `${name(e.killer)} took you down` : 'You fell', score: e.killer !== me ? `You ${s[0]} - ${s[1]} ${name(e.killer)}` : '' });
            void this.platform.showMidgame('midgame_respawn');
          }
          break;
        }
        case 'robbed': {
          const shop = snap?.shops.find((s) => s.id === e.shop);
          if (e.robber === me) {
            const owner = shop?.owner ?? -1;
            const s = owner >= 0 ? self?.robH2h[owner] ?? [1, 0] : null;
            this.ui.popupShow({ kind: 'rob', title: 'ROBBED!', subtitle: `+${money(e.amount)} in your bag. Get it to the BANK!`, score: s ? `You ${s[0]} - ${s[1]} ${shop?.ownerName ?? ''}` : `${shop?.ownerName ?? ''} (away)` });
            this.audio.play('sfx.rob.done');
            if (!e.questCredit) this.ui.toast('Robbed this shop recently: no quest credit', 'info');
          } else if (e.owner === me) {
            const s = self?.robH2h[e.robber] ?? [0, 1];
            this.ui.popupShow({ kind: 'robbed', title: 'YOUR BUSINESS WAS ROBBED', subtitle: `${name(e.robber)} stole ${money(e.amount)}`, score: `You ${s[0]} - ${s[1]} ${name(e.robber)}` });
            this.audio.play('sfx.alarm');
          }
          break;
        }
        case 'robStart': {
          const shop = snap?.shops.find((s) => s.id === e.shop);
          if (shop?.owner === me) { this.ui.toast(`${name(e.robber)} is robbing your shop!`, 'bad'); this.audio.play('sfx.alarm'); }
          break;
        }
        case 'deposit': if (e.player === me) { this.ui.toast(`Deposited ${money(e.amount)} in the bank`, 'cash'); this.audio.play('sfx.cash'); void this.platform.showMidgame('midgame_after_deposit'); } break;
        case 'withdraw': if (e.player === me) { this.ui.toast(`Withdrew ${money(e.amount)}`, 'cash'); this.audio.play('sfx.cash', 0.6); } break;
        case 'collect': if (e.player === me) { this.ui.toast(`Collected ${money(e.amount)} from your vault`, 'cash'); this.audio.play('sfx.cash'); } break;
        case 'upgrade': if (e.player === me) { this.ui.toast(`Shop upgraded to Level ${e.level}!`, 'good'); this.audio.play('sfx.upgrade'); if (e.level >= 5) this.platform.happytime(); } break;
        case 'business': if (e.player === me) { this.ui.toast('Business type changed', 'good'); this.audio.play('sfx.upgrade'); } break;
        case 'quest': if (e.player === me) { this.ui.toast(`Quest done: ${e.text} (+${money(e.reward)})`, 'good'); this.audio.play('sfx.quest'); } break;
        case 'purchase': if (e.player === me) { this.audio.play('sfx.cash', 0.5); } break;
        case 'notice': if (e.player === me) this.ui.toast(e.text, 'bad'); break;
        case 'bagDrop': if (e.player === me) this.ui.toast('You dropped your money bag!', 'bad'); break;
        case 'bagPickup': if (e.player === me) { this.ui.toast(`Picked up a bag: ${money(e.amount)}`, 'cash'); this.audio.play('sfx.cash'); } break;
        case 'enterVehicle': case 'exitVehicle': if (e.player === me) this.audio.play('sfx.car.door'); break;
        case 'reload': if (e.player === me) this.audio.play('sfx.reload'); break;
        case 'jump': if (e.player === me) this.audio.play('sfx.jump', 0.5); break;
        case 'ping': if (snap?.players.find((p) => p.id === e.player)?.duo === snap?.players.find((p) => p.id === me)?.duo) this.ui.toast(`${name(e.player)}: Over here!`); break;
        default: break;
      }
    }
  }
}

