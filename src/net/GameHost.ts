import { SIM } from '../content/tuning';
import { Sim, type OfflineShopSeed } from '../sim/Sim';
import type { InputFrame, PlayerId, PlayerProfile, PlayerState, SimEvent } from '../sim/types';
import { PROTOCOL_VERSION, q, qa, type ClientMessage, type HostMessage, type NetSelf, type Snapshot } from './protocol';
import type { PeerId, Transport } from './Transport';

export interface HostHooks {
  /** Called when a player leaves or periodically, so progress is saved (backend). */
  saveProfile?(profile: PlayerProfile): void;
  /** Called with every sim event (analytics, robbery notifications). */
  onEvents?(events: SimEvent[], sim: Sim): void;
  onPlayersChanged?(sim: Sim): void;
}

interface Peer { transport: Transport; peer: PeerId; player: PlayerId | null }

const SAVE_INTERVAL_S = 15;

/**
 * Host side of a room: owns the authoritative Sim, accepts players from any number of transports,
 * applies their inputs, and sends snapshots and events (§4.2).
 */
export class GameHost {
  readonly sim: Sim;
  private readonly peers = new Map<string, Peer>();
  private acc = 0;
  private snapAcc = 0;
  private saveAcc = 0;
  private readonly unsubs: (() => void)[] = [];
  readonly roomId: string;

  constructor(private readonly transports: Transport[], private readonly hooks: HostHooks = {}, opts: { seed?: number; roomId?: string; offlineShops?: OfflineShopSeed[] } = {}) {
    this.sim = new Sim({ seed: opts.seed ?? Date.now() & 0xffff });
    this.roomId = opts.roomId ?? 'local';
    for (const t of transports) {
      this.unsubs.push(
        t.onMessage((from, msg) => this.handle(t, from, msg as ClientMessage)),
        t.onPeerLeave((peer) => this.drop(t, peer)),
      );
    }
    for (const s of opts.offlineShops ?? []) this.sim.addOfflineShop(s);
  }

  private key(t: Transport, peer: PeerId): string {
    return `${this.transports.indexOf(t)}:${peer}`;
  }

  private handle(t: Transport, from: PeerId, msg: ClientMessage): void {
    const k = this.key(t, from);
    switch (msg.t) {
      case 'hello': {
        if (msg.v !== PROTOCOL_VERSION) { t.send(from, { t: 'reject', reason: 'version' } satisfies HostMessage, 'reliable'); return; }
        if (this.peers.get(k)?.player) return;
        try {
          const p = this.sim.addPlayer({ accountId: msg.accountId, name: msg.name.slice(0, 20), profile: msg.profile ?? undefined, preferDuo: msg.preferDuo });
          this.peers.set(k, { transport: t, peer: from, player: p.id });
          t.send(from, { t: 'welcome', v: PROTOCOL_VERSION, playerId: p.id, roomId: this.roomId } satisfies HostMessage, 'reliable');
          this.hooks.onPlayersChanged?.(this.sim);
        } catch (e) {
          t.send(from, { t: 'reject', reason: e instanceof Error ? e.message : 'join failed' } satisfies HostMessage, 'reliable');
        }
        return;
      }
      case 'input': {
        const p = this.peers.get(k);
        if (p?.player) this.sim.setInput(p.player, sanitizeInput(msg.f));
        return;
      }
      case 'cmd': {
        const p = this.peers.get(k);
        if (p?.player && msg.c && typeof msg.c.type === 'string') this.sim.queueCommand(p.player, msg.c);
        return;
      }
      case 'bye':
        this.drop(t, from);
        return;
    }
  }

  private drop(t: Transport, peer: PeerId): void {
    const k = this.key(t, peer);
    const p = this.peers.get(k);
    if (!p) return;
    this.peers.delete(k);
    if (p.player !== null) {
      const profile = this.sim.removePlayer(p.player);
      if (profile) this.hooks.saveProfile?.(profile);
      this.hooks.onPlayersChanged?.(this.sim);
    }
  }

  /** Advance by real elapsed seconds. Runs fixed sim ticks and sends snapshots. */
  update(realDt: number): void {
    this.acc += Math.min(realDt, 0.25);
    const dt = this.sim.dt;
    let stepped = false;
    while (this.acc >= dt) {
      this.acc -= dt;
      this.sim.step();
      stepped = true;
    }
    if (!stepped) return;
    const events = this.sim.drainEvents();
    if (events.length) {
      this.hooks.onEvents?.(events, this.sim);
      for (const p of this.peers.values()) p.transport.send(p.peer, { t: 'events', e: events } satisfies HostMessage, 'reliable');
    }
    this.snapAcc += realDt;
    const loopbackOnly = this.transports.length === 1 && this.transports[0]?.peers().every((x) => x === 'local');
    const interval = loopbackOnly ? 0 : 1 / SIM.snapshotHz;
    if (this.snapAcc >= interval) {
      this.snapAcc = 0;
      const base = this.buildPublic();
      for (const p of this.peers.values()) {
        const self = p.player !== null ? this.sim.players.get(p.player) : undefined;
        const snap: Snapshot = { ...base, self: self ? buildSelf(self, this.sim.shopOf(self)?.offlineIncomeEnabled ?? true) : null };
        p.transport.send(p.peer, { t: 'snap', s: snap } satisfies HostMessage, 'unreliable');
      }
    }
    this.saveAcc += realDt;
    if (this.saveAcc > SAVE_INTERVAL_S) {
      this.saveAcc = 0;
      this.saveAll();
    }
  }

  saveAll(): void {
    for (const p of this.sim.players.values()) if (!p.isBot) this.hooks.saveProfile?.(this.sim.profileOf(p));
  }

  private buildPublic(): Omit<Snapshot, 'self'> {
    const s = this.sim;
    return {
      tick: s.tick,
      time: s.time,
      players: [...s.players.values()].map((p) => ({
        id: p.id, name: p.name, duo: p.duo, bot: p.isBot, x: q(p.x), y: q(p.y), z: q(p.z), yaw: qa(p.yaw), aimYaw: qa(p.aimYaw), aimPitch: qa(p.aimPitch),
        hp: Math.ceil(p.health), alive: p.alive, veh: p.vehicle ?? -1, seat: p.seat, weapon: p.weapons[p.equipped] ?? null, bag: Math.floor(p.bag),
        reloading: p.reloadUntil > 0, protected: s.time < p.spawnProtectUntil, moving: q(Math.hypot(p.vx, p.vz)), shopId: p.shopId, kills: p.kills, deaths: p.deaths,
      })),
      vehicles: [...s.vehicles.values()].map((v) => ({ id: v.id, kind: v.kind, owner: v.owner ?? -1, x: q(v.x), z: q(v.z), yaw: qa(v.yaw), speed: q(v.speed), slip: q(v.slip), steer: qa(v.steer), hp: Math.ceil(v.health), wrecked: v.wreckedAt > 0, seats: v.seats.map((x) => x ?? -1) })),
      shops: s.shops.map((sh) => ({
        id: sh.id, lotId: sh.lotId, owner: sh.owner ?? -1, ownerName: sh.ownerName, ownerDuo: sh.ownerDuo ?? -1, offline: sh.offline, level: sh.level,
        business: sh.business, vault: Math.floor(sh.vault), rob: qa(sh.robProgress), robber: sh.robber ?? -1, cooldown: Math.max(0, Math.ceil(sh.robbedUntil - s.time)),
      })),
      bags: s.bags.map((b) => ({ id: b.id, x: q(b.x), z: q(b.z), amount: b.amount })),
      duos: s.duos.map((d) => ({ id: d.id, name: d.name, color: d.color, members: [...d.members] })),
    };
  }

  close(reason = 'host closed'): void {
    this.saveAll();
    for (const p of this.peers.values()) p.transport.send(p.peer, { t: 'end', reason } satisfies HostMessage, 'reliable');
    this.unsubs.forEach((u) => u());
  }
}

function buildSelf(p: PlayerState, offlineIncome: boolean): NetSelf {
  return {
    id: p.id, cash: Math.floor(p.cash), bank: Math.floor(p.bank), bag: Math.floor(p.bag), weapons: [...p.weapons], ammo: { ...p.ammo }, mag: { ...p.mag },
    equipped: p.equipped, ownedVehicles: [...p.ownedVehicles], activeVehicle: p.activeVehicle ?? -1, quests: p.quests.map((x) => ({ ...x })),
    h2h: { ...p.h2h }, robH2h: { ...p.robH2h }, offlineIncome, incomeBoostUntil: p.incomeBoostUntil, respawnAt: p.respawnAt, ackSeq: p.lastInputSeq,
    tutorialStep: p.tutorialStep, vx: q(p.vx), vy: q(p.vy), vz: q(p.vz), onGround: p.onGround,
  };
}

function finite(v: unknown, lo: number, hi: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return Math.max(lo, Math.min(hi, n));
}

/** Never trust client input (§4.2 anti-cheat). */
function sanitizeInput(f: InputFrame): InputFrame {
  return {
    seq: Math.floor(finite(f.seq, 0, 2 ** 31)), forward: finite(f.forward, -1, 1), right: finite(f.right, -1, 1),
    yaw: finite(f.yaw, -1e4, 1e4), pitch: finite(f.pitch, -2, 2), aimYaw: finite(f.aimYaw, -1e4, 1e4), aimPitch: finite(f.aimPitch, -1.6, 1.6),
    buttons: Math.floor(finite(f.buttons, 0, 255)),
  };
}

