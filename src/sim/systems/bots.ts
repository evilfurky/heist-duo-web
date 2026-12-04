import { BOT_RULES } from '../../content/bots';
import { ECONOMY } from '../../content/economy';
import { MAX_SHOP_LEVEL, shopLevel } from '../../content/shopLevels';
import { CHARACTER } from '../../content/tuning';
import { VEHICLE_RULES, VEHICLES } from '../../content/vehicles';
import { WEAPONS } from '../../content/weapons';
import { Rng, clamp, dist, wrapAngle } from '../math';
import type { Sim } from '../Sim';
import { BTN, type InputFrame, type PlayerId, type PlayerState, type ShopState } from '../types';
import { bankPad } from './economy';
import { findPath } from './navigation';

type Goal =
  | { kind: 'idle'; until: number }
  | { kind: 'rob'; shopId: number }
  | { kind: 'bank' }
  | { kind: 'home' }
  | { kind: 'defend'; shopId: number }
  | { kind: 'follow'; leader: PlayerId };

interface Waypoint { x: number; z: number; r: number }

/**
 * Bot duo AI (P6). Decides a goal, follows the road graph to it, drives when far, and fights enemies
 * in range. Produces an InputFrame like a human client, so bots use the same rules as players.
 */
export class BotBrain {
  private goal: Goal = { kind: 'idle', until: 0 };
  private path: Waypoint[] = [];
  private nextThink = 0;
  private target: PlayerId | null = null;
  private targetSeenAt = 0;
  private stuckTime = 0;
  private lastX = 0;
  private lastZ = 0;
  private readonly rng: Rng;
  private seq = 0;
  private firePulse = false;

  constructor(readonly id: PlayerId, seed: number) {
    this.rng = new Rng(Math.floor(seed * 1e9));
  }

  goalKind(): Goal['kind'] { return this.goal.kind; }

  update(sim: Sim, dt: number): void {
    const p = sim.players.get(this.id);
    if (!p) return;
    const input: InputFrame = { seq: ++this.seq, forward: 0, right: 0, yaw: p.yaw, pitch: 0, aimYaw: p.aimYaw, aimPitch: 0, buttons: 0 };
    if (!p.alive) { this.path = []; sim.setInput(p.id, input); return; }

    if (sim.time >= this.nextThink) {
      this.nextThink = sim.time + BOT_RULES.thinkInterval * this.rng.range(0.8, 1.2);
      this.think(sim, p);
    }

    this.navigate(sim, p, input, dt);
    this.fight(sim, p, input);
    this.manageEconomy(sim, p);
    sim.setInput(p.id, input);
  }

  // ------------------------------------------------------------------ decisions

  private think(sim: Sim, p: PlayerState): void {
    // Pick a combat target.
    this.target = null;
    let best: number = BOT_RULES.aggroRange;
    const own0 = sim.shopOf(p);
    const ownLot = own0 ? sim.lotOf(own0) : undefined;
    for (const o of sim.players.values()) {
      if (!o.alive || o.duo === p.duo || sim.time < o.spawnProtectUntil) continue;
      const d = dist(p.x, p.z, o.x, o.z);
      // Engage when attacked, defending, carrying loot, robbing, or when an enemy gets very close.
      const nearOwnShop = ownLot !== undefined && dist(o.x, o.z, ownLot.lot.x, ownLot.lot.z) < (own0?.robber !== null ? BOT_RULES.defendRange : BOT_RULES.lotGuardRange);
      const robTarget = this.goal.kind === 'rob' ? sim.shops.find((x) => x.id === (this.goal as { shopId: number }).shopId) : undefined;
      const robLot = robTarget ? sim.lotOf(robTarget) : undefined;
      const atRobScene = robLot !== undefined && dist(p.x, p.z, robLot.lot.x, robLot.lot.z) < BOT_RULES.robSceneRange;
      const provoked = (p.lastHurtBy === o.id && sim.time - p.lastHurtAt < 8)
        || nearOwnShop
        || (o.bag > 0 && d < BOT_RULES.bagChaseRange)
        || atRobScene || this.goal.kind === 'defend' || d < BOT_RULES.closeAggroRange;
      if (!provoked) continue;
      if (d < best && sim.world.lineOfSight(p.x, p.y + CHARACTER.eyeHeight, p.z, o.x, o.y + 1.2, o.z)) {
        best = d;
        if (this.target !== o.id) this.targetSeenAt = sim.time;
        this.target = o.id;
      }
    }

    const own = sim.shopOf(p);
    // Defend own shop when someone is robbing it.
    if (own && own.robber !== null && this.goal.kind !== 'defend') {
      this.setGoal(sim, p, { kind: 'defend', shopId: own.id });
      return;
    }
    if (this.goal.kind === 'defend') {
      const s = sim.shops.find((x) => x.id === (this.goal as { shopId: number }).shopId);
      if (!s || s.robber === null) this.setGoal(sim, p, { kind: 'idle', until: sim.time + 2 });
      return;
    }

    // A bot whose duo partner is human follows and helps them.
    const partner = sim.duos[p.duo]?.members.map((m) => sim.players.get(m)).find((m) => m && m.id !== p.id && !m.isBot);
    if (partner && p.bag === 0) {
      if (this.goal.kind !== 'follow' || this.path.length === 0) this.setGoal(sim, p, { kind: 'follow', leader: partner.id });
      return;
    }

    if (p.bag > 0 && this.goal.kind !== 'bank') { this.setGoal(sim, p, { kind: 'bank' }); return; }

    switch (this.goal.kind) {
      case 'idle':
        if (sim.time >= this.goal.until) {
          const shop = this.pickShopToRob(sim, p);
          if (shop) this.setGoal(sim, p, { kind: 'rob', shopId: shop.id });
          else this.setGoal(sim, p, { kind: 'idle', until: sim.time + 5 });
        }
        break;
      case 'rob': {
        const s = sim.shops.find((x) => x.id === (this.goal as { shopId: number }).shopId);
        if (!s || s.robbedUntil > sim.time) this.setGoal(sim, p, p.bag > 0 ? { kind: 'bank' } : { kind: 'idle', until: sim.time + 1 });
        break;
      }
      case 'bank':
        if (p.bag === 0 && this.path.length === 0) this.setGoal(sim, p, { kind: 'home' });
        break;
      case 'home':
        if (this.path.length === 0) this.setGoal(sim, p, { kind: 'idle', until: sim.time + this.rng.range(BOT_RULES.idleMin, BOT_RULES.idleMax) });
        break;
      case 'follow':
        this.setGoal(sim, p, { kind: 'idle', until: sim.time + 1 });
        break;
    }
  }

  private pickShopToRob(sim: Sim, p: PlayerState): ShopState | null {
    let best: ShopState | null = null;
    let bestScore = -Infinity;
    for (const s of sim.shops) {
      if (s.ownerDuo === p.duo || s.robbedUntil > sim.time) continue;
      const last = p.robHistory[s.id];
      if (last !== undefined && sim.time - last < ECONOMY.reRobTargetCooldownSeconds) continue;
      const lot = sim.lotOf(s);
      if (!lot) continue;
      const d = dist(p.x, p.z, lot.registerX, lot.registerZ);
      const score = Math.max(ECONOMY.robMinLoot, s.vault * ECONOMY.robVaultShare) / (60 + d) + this.rng.range(0, 2);
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  private setGoal(sim: Sim, p: PlayerState, goal: Goal): void {
    this.goal = goal;
    this.path = [];
    const dest = this.destination(sim, p);
    if (!dest) return;
    this.path = this.planPath(sim, p, dest);
  }

  private destination(sim: Sim, p: PlayerState): { x: number; z: number; via?: { x: number; z: number }[] } | null {
    switch (this.goal.kind) {
      case 'rob':
      case 'defend': {
        const shopId = this.goal.shopId;
        const s = sim.shops.find((x) => x.id === shopId);
        const lot = s ? sim.lotOf(s) : undefined;
        if (!lot) return null;
        return { x: lot.registerX + this.rng.range(-0.6, 0.6), z: lot.registerZ + this.rng.range(-0.6, 0.6), via: [{ x: lot.approachX, z: lot.approachZ }, { x: lot.doorX, z: lot.doorZ }] };
      }
      case 'home': {
        const s = sim.shopOf(p);
        const lot = s ? sim.lotOf(s) : undefined;
        if (!lot) return null;
        return { x: lot.registerX, z: lot.registerZ, via: [{ x: lot.approachX, z: lot.approachZ }, { x: lot.doorX, z: lot.doorZ }] };
      }
      case 'bank':
        return { x: bankPad.x + this.rng.range(-2, 2), z: bankPad.z + 1 };
      case 'follow': {
        const l = sim.players.get(this.goal.leader);
        if (!l) return null;
        return { x: l.x, z: l.z };
      }
      case 'idle':
        return null;
    }
  }

  private planPath(sim: Sim, p: PlayerState, dest: { x: number; z: number; via?: { x: number; z: number }[] }): Waypoint[] {
    const out: Waypoint[] = [];
    // Leave a shop through its door first.
    for (const s of sim.shops) {
      const lot = sim.lotOf(s);
      if (lot && Math.abs(p.x - lot.lot.x) < 6.5 && Math.abs(p.z - lot.lot.z) < 6.5) {
        out.push({ x: lot.doorX, z: lot.doorZ, r: 1.2 }, { x: lot.approachX, z: lot.approachZ, r: 3 });
        break;
      }
    }
    const first = dest.via?.[0] ?? dest;
    const startX = out.at(-1)?.x ?? p.x, startZ = out.at(-1)?.z ?? p.z;
    const direct = dist(startX, startZ, first.x, first.z) < 25 && sim.world.lineOfSight(startX, 1, startZ, first.x, 1, first.z);
    if (!direct) for (const n of findPath(startX, startZ, first.x, first.z)) out.push({ x: n.x, z: n.z, r: BOT_RULES.waypointRadius });
    for (const v of dest.via ?? []) out.push({ x: v.x, z: v.z, r: 1.2 });
    out.push({ x: dest.x, z: dest.z, r: this.goal.kind === 'follow' ? 4 : 0.6 });
    return out;
  }

  // ------------------------------------------------------------------ movement

  private navigate(sim: Sim, p: PlayerState, input: InputFrame, dt: number): void {
    if (this.goal.kind === 'follow' && this.rideWithLeader(sim, p, this.goal.leader, input)) return;
    const wp = this.path[0];
    const inVehicle = p.vehicle !== null ? sim.vehicles.get(p.vehicle) : undefined;
    if (!wp) {
      if (inVehicle && p.seat === 0) this.toggleInteract(p, input);
      return;
    }
    const remaining = this.remainingDistance(p);
    // Drive when the trip is long and the bot's car is close.
    if (!inVehicle && remaining > BOT_RULES.driveDistance && p.activeVehicle !== null && this.goal.kind !== 'follow') {
      const car = sim.vehicles.get(p.activeVehicle);
      if (car && car.wreckedAt === 0 && car.seats[0] === null && dist(p.x, p.z, car.x, car.z) < 30) {
        if (dist(p.x, p.z, car.x, car.z) < 3.5) this.toggleInteract(p, input);
        else this.walkTowards(p, car.x, car.z, input, true);
        return;
      }
    }
    if (inVehicle && p.seat === 0) {
      if (remaining < 18) { this.toggleInteract(p, input); return; }
      this.driveTowards(inVehicle, wp, input);
      if (dist(p.x, p.z, wp.x, wp.z) < Math.max(wp.r, 5)) this.path.shift();
      return;
    }
    if (inVehicle) { this.toggleInteract(p, input); return; }

    const d = dist(p.x, p.z, wp.x, wp.z);
    if (d < wp.r) {
      this.path.shift();
      if (this.path.length === 0 && this.goal.kind === 'rob') this.path.push({ x: wp.x, z: wp.z, r: 0.4 });
      return;
    }
    this.walkTowards(p, wp.x, wp.z, input, d > 12);
    // Unstick: jump and nudge sideways when not making progress.
    const moved = dist(p.x, p.z, this.lastX, this.lastZ);
    this.lastX = p.x; this.lastZ = p.z;
    this.stuckTime = moved < 0.5 * CHARACTER.walkSpeed * dt ? this.stuckTime + dt : 0;
    if (this.stuckTime > 0.8) { input.buttons |= BTN.jump; input.right = this.rng.next() > 0.5 ? 1 : -1; }
    if (this.stuckTime > 3) { this.stuckTime = 0; this.setGoal(sim, p, this.goal); }
  }

  private remainingDistance(p: PlayerState): number {
    let total = 0, x = p.x, z = p.z;
    for (const w of this.path) { total += dist(x, z, w.x, w.z); x = w.x; z = w.z; }
    return total;
  }

  private walkTowards(p: PlayerState, x: number, z: number, input: InputFrame, sprint: boolean): void {
    input.yaw = Math.atan2(x - p.x, z - p.z);
    input.forward = 1;
    if (sprint) input.buttons |= BTN.sprint;
  }

  private driveTowards(v: { x: number; z: number; yaw: number; speed: number; kind: keyof typeof VEHICLES }, wp: Waypoint, input: InputFrame): void {
    const target = Math.atan2(wp.x - v.x, wp.z - v.z);
    const diff = wrapAngle(target - v.yaw);
    input.right = clamp(-diff * 2.2, -1, 1);
    const sharp = Math.abs(diff) > 0.6;
    const max = VEHICLES[v.kind].maxSpeed * (sharp ? 0.35 : 0.8);
    input.forward = v.speed > max ? -0.4 : 1;
  }

  private interactLatch = false;
  /**
   * Following a human partner: hop in as a passenger when they drive off nearby, stay seated while
   * they drive, and get out when they do. Returns true when it handled this tick's movement.
   */
  private rideWithLeader(sim: Sim, p: PlayerState, leaderId: PlayerId, input: InputFrame): boolean {
    const leader = sim.players.get(leaderId);
    if (!leader) return false;
    const leaderCar = leader.vehicle !== null ? sim.vehicles.get(leader.vehicle) : undefined;
    if (p.vehicle !== null) {
      // Seated: stay while the leader is in the same car, otherwise get out.
      if (!leaderCar || leaderCar.id !== p.vehicle) this.toggleInteract(p, input);
      else this.interactLatch = false;
      return true;
    }
    if (!leaderCar || leaderCar.wreckedAt > 0 || !leaderCar.seats.includes(null)) return false;
    const d = dist(p.x, p.z, leaderCar.x, leaderCar.z);
    if (d > BOT_RULES.rideAlongRange) return false;
    if (d < VEHICLE_RULES.enterRadius + VEHICLES[leaderCar.kind].length / 2 - 0.5) this.toggleInteract(p, input);
    else this.walkTowards(p, leaderCar.x, leaderCar.z, input, true);
    return true;
  }

  private toggleInteract(_p: PlayerState, input: InputFrame): void {
    // Alternate pressed/released so the edge-triggered interact fires.
    this.interactLatch = !this.interactLatch;
    if (this.interactLatch) input.buttons |= BTN.interact;
  }

  // ------------------------------------------------------------------ combat

  private fight(sim: Sim, p: PlayerState, input: InputFrame): void {
    if (this.target === null || (p.vehicle !== null && p.seat === 0)) return;
    const t = sim.players.get(this.target);
    if (!t || !t.alive) { this.target = null; return; }
    if (sim.time - this.targetSeenAt < BOT_RULES.reactionSeconds) return;
    const ex = p.x, ey = p.y + CHARACTER.eyeHeight, ez = p.z;
    const dx = t.x + t.vx * 0.1 - ex, dz = t.z + t.vz * 0.1 - ez, dy = t.y + 1.1 - ey;
    const err = BOT_RULES.aimError * (1.2 - BOT_RULES.difficulty);
    input.aimYaw = Math.atan2(dx, dz) + this.rng.range(-err, err);
    input.aimPitch = Math.atan2(dy, Math.hypot(dx, dz)) + this.rng.range(-err, err) * 0.5;
    // Face the target when standing still (robbing) so it looks intentional.
    if (input.forward === 0) input.yaw = input.aimYaw;
    // Prefer the best owned weapon in range.
    const d = Math.hypot(dx, dz);
    let slot = 0, bestDps = 0;
    p.weapons.forEach((w, i) => {
      const def = WEAPONS[w];
      const usable = (p.mag[w] ?? 0) + (p.ammo[w] ?? 0) > 0 && def.range > d;
      const dps = def.damage * def.pellets * def.fireRate;
      if (usable && dps > bestDps) { bestDps = dps; slot = i; }
    });
    if (p.equipped !== slot && p.reloadUntil === 0) sim.queueCommand(p.id, { type: 'equip', slot });
    const w = p.weapons[p.equipped];
    if (!w) return;
    if (WEAPONS[w].automatic) input.buttons |= BTN.fire;
    else { this.firePulse = !this.firePulse; if (this.firePulse) input.buttons |= BTN.fire; }
  }

  // ------------------------------------------------------------------ economy

  private manageEconomy(sim: Sim, p: PlayerState): void {
    if (sim.tick % 90 !== this.id % 90) return;
    const shop = sim.shopOf(p);
    if (shop && shop.level < MAX_SHOP_LEVEL && p.bank >= shopLevel(shop.level + 1).upgradeCost * BOT_RULES.upgradeReserve) {
      sim.queueCommand(p.id, { type: 'upgradeShop' });
    }
    // Bots restock ammo with their own cash (abstracted gun-shop visit).
    for (const w of p.weapons) {
      const def = WEAPONS[w];
      if ((p.ammo[w] ?? 0) < def.magSize && p.cash >= def.ammoPrice) { p.cash -= def.ammoPrice; p.ammo[w] = (p.ammo[w] ?? 0) + def.ammoPack; }
    }
    if (shop && shop.business === 'market' && shop.level >= 5 && p.bank > 30000) sim.queueCommand(p.id, { type: 'setBusiness', business: 'tech' });
  }
}
