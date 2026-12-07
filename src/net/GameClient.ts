import { SIM } from '../content/tuning';
import { lerp, lerpAngle } from '../sim/math';
import { stepCharacter, type CharacterBody } from '../sim/systems/movement';
import type { Command, InputFrame, PlayerProfile, SimEvent } from '../sim/types';
import { defaultWorld } from '../sim/world';
import { Emitter, type Transport } from './Transport';
import { PROTOCOL_VERSION, type ClientMessage, type HostMessage, type NetPlayer, type NetVehicle, type Snapshot } from './protocol';

interface Buffered { snap: Snapshot; at: number }

export interface ViewPlayer extends NetPlayer { local: boolean }
export interface ViewState { players: ViewPlayer[]; vehicles: NetVehicle[]; snap: Snapshot }

export interface JoinInfo { accountId: string; name: string; profile: PlayerProfile | null; preferDuo?: number }

/**
 * Client side of a room. Sends inputs and commands, buffers snapshots for interpolation and
 * predicts the local character (reconciled against the host's acknowledged input sequence).
 */
export class GameClient {
  playerId = -1;
  roomId = '';
  private readonly buffer: Buffered[] = [];
  readonly events = new Emitter<[SimEvent[]]>();
  readonly ended = new Emitter<[string]>();
  readonly welcomed = new Emitter<[number]>();
  private readonly pending: InputFrame[] = [];
  private body: CharacterBody = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: true };
  private prevBody: CharacterBody = { ...this.body };
  private predicting = false;
  private readonly world = defaultWorld();
  /** Visual correction offset, decays to zero so reconciliation never snaps visibly. */
  private corr = { x: 0, y: 0, z: 0 };
  private lastStepAt = 0;
  private readonly unsubs: (() => void)[] = [];
  /** Interpolation delay for remote entities (seconds). */
  interpDelay: number = SIM.interpDelay;
  /**
   * Smoothed estimate of (server time - local time) in seconds. Snapshots arrive at frame
   * boundaries, up to one tick early or late, so using the newest arrival directly makes the
   * render clock jitter by a whole tick. That is invisible at walking speed but makes fast cars
   * judder. Averaging the offset gives a render clock that advances evenly every frame.
   */
  private clockOffset: number | null = null;

  constructor(private readonly transport: Transport, private readonly join: JoinInfo) {
    this.unsubs.push(
      transport.onMessage((_from, msg) => this.handle(msg as HostMessage)),
      transport.onHostLost(() => this.ended.emit('The host left the game.')),
    );
  }

  start(): void {
    const host = this.transport.hostId();
    if (!host) throw new Error('No host');
    this.send({ t: 'hello', v: PROTOCOL_VERSION, accountId: this.join.accountId, name: this.join.name, profile: this.join.profile, preferDuo: this.join.preferDuo });
  }

  private send(msg: ClientMessage): void {
    const host = this.transport.hostId();
    if (host) this.transport.send(host, msg, msg.t === 'input' ? 'unreliable' : 'reliable');
  }

  private handle(msg: HostMessage): void {
    switch (msg.t) {
      case 'welcome':
        this.playerId = msg.playerId;
        this.roomId = msg.roomId;
        this.welcomed.emit(msg.playerId);
        return;
      case 'snap':
        this.onSnapshot(msg.s);
        return;
      case 'events':
        this.events.emit(msg.e);
        return;
      case 'reject':
      case 'end':
        this.ended.emit(msg.reason);
        return;
    }
  }

  private onSnapshot(s: Snapshot): void {
    const last = this.buffer.at(-1);
    if (last && s.tick <= last.snap.tick) return; // out of order (unreliable channel)
    const at = now();
    this.buffer.push({ snap: s, at });
    const sample = s.time - at / 1000;
    if (this.clockOffset === null || Math.abs(sample - this.clockOffset) > 0.25) this.clockOffset = sample;
    else this.clockOffset += (sample - this.clockOffset) * 0.05;
    while (this.buffer.length > 30) this.buffer.shift();
    this.reconcile(s);
  }

  private reconcile(s: Snapshot): void {
    const me = s.players.find((p) => p.id === this.playerId);
    const self = s.self;
    if (!me || !self) return;
    const canPredict = me.alive && me.veh < 0;
    if (!canPredict) {
      this.predicting = false;
      this.pending.length = 0;
      this.body = { x: me.x, y: me.y, z: me.z, vx: 0, vy: 0, vz: 0, yaw: me.yaw, onGround: true };
      this.prevBody = { ...this.body };
      return;
    }
    const before = { ...this.body };
    while (this.pending.length && (this.pending[0]?.seq ?? 0) <= self.ackSeq) this.pending.shift();
    const b: CharacterBody = { x: me.x, y: me.y, z: me.z, vx: self.vx, vy: self.vy, vz: self.vz, yaw: me.yaw, onGround: self.onGround };
    const speedMul = me.bag > 0 ? 0.8 : 1;
    for (const f of this.pending) stepCharacter(b, f, 1 / SIM.tickHz, this.world, { speedMul });
    if (this.predicting) {
      const ex = before.x - b.x, ey = before.y - b.y, ez = before.z - b.z;
      if (ex * ex + ey * ey + ez * ez < 9) { this.corr.x += ex; this.corr.y += ey; this.corr.z += ez; } else { this.corr = { x: 0, y: 0, z: 0 }; }
    }
    this.body = b;
    this.predicting = true;
  }

  /** Called at the input tick rate with the local input. */
  sendInput(f: InputFrame): void {
    this.send({ t: 'input', f });
    const me = this.latest()?.players.find((p) => p.id === this.playerId);
    if (this.predicting && me && me.alive && me.veh < 0) {
      this.prevBody = { ...this.body };
      stepCharacter(this.body, f, 1 / SIM.tickHz, this.world, { speedMul: me.bag > 0 ? 0.8 : 1 });
      this.pending.push(f);
      if (this.pending.length > 60) this.pending.shift();
    }
    this.lastStepAt = now();
  }

  sendCommand(c: Command): void {
    this.send({ t: 'cmd', c });
  }

  latest(): Snapshot | null {
    return this.buffer.at(-1)?.snap ?? null;
  }

  /** Interpolated view for rendering at real time `t` (ms). */
  view(t = now()): ViewState | null {
    const last = this.buffer.at(-1);
    if (!last) return null;
    const serverNow = this.clockOffset === null ? last.snap.time + (t - last.at) / 1000 : t / 1000 + this.clockOffset;
    const renderTime = serverNow - this.interpDelay;
    let a = this.buffer[0], b = last;
    for (let i = this.buffer.length - 1; i > 0; i--) {
      const x = this.buffer[i - 1], y = this.buffer[i];
      if (x && y && x.snap.time <= renderTime) { a = x; b = y; break; }
    }
    if (!a) a = b;
    const span = b.snap.time - a.snap.time;
    const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (renderTime - a.snap.time) / span)) : 1;
    const prevPlayers = new Map(a.snap.players.map((p) => [p.id, p]));
    const players: ViewPlayer[] = b.snap.players.map((p) => {
      const o = prevPlayers.get(p.id) ?? p;
      return { ...p, x: lerp(o.x, p.x, alpha), y: lerp(o.y, p.y, alpha), z: lerp(o.z, p.z, alpha), yaw: lerpAngle(o.yaw, p.yaw, alpha), local: p.id === this.playerId };
    });
    const prevV = new Map(a.snap.vehicles.map((v) => [v.id, v]));
    const vehicles = b.snap.vehicles.map((v) => {
      const o = prevV.get(v.id) ?? v;
      return { ...v, x: lerp(o.x, v.x, alpha), z: lerp(o.z, v.z, alpha), yaw: lerpAngle(o.yaw, v.yaw, alpha) };
    });
    // The local character comes from prediction, smoothed between input ticks.
    const me = players.find((p) => p.local);
    if (me && this.predicting && me.alive && me.veh < 0) {
      const k = Math.max(0, Math.min(1, (t - this.lastStepAt) / (1000 / SIM.tickHz)));
      const decay = Math.pow(0.001, 1 / 60);
      this.corr.x *= decay; this.corr.y *= decay; this.corr.z *= decay;
      me.x = lerp(this.prevBody.x, this.body.x, k) + this.corr.x;
      me.y = lerp(this.prevBody.y, this.body.y, k) + this.corr.y;
      me.z = lerp(this.prevBody.z, this.body.z, k) + this.corr.z;
      me.yaw = lerpAngle(this.prevBody.yaw, this.body.yaw, k);
    }
    return { players, vehicles, snap: b.snap };
  }

  close(): void {
    this.send({ t: 'bye' });
    this.unsubs.forEach((u) => u());
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
