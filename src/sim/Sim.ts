import { BOT_NAMES, ROOM_RULES } from '../content/bots';
import { BUSINESS_TYPES } from '../content/businessTypes';
import { ECONOMY } from '../content/economy';
import { MAP, facingYaw } from '../content/map';
import { shopLevel } from '../content/shopLevels';
import { CHARACTER, SIM } from '../content/tuning';
import { STARTING_VEHICLES, VEHICLES, type VehicleId } from '../content/vehicles';
import { STARTING_AMMO, STARTING_WEAPONS, WEAPONS } from '../content/weapons';
import { Rng } from './math';
import { stepCombat, killPlayer } from './systems/combat';
import { applyCommand } from './systems/commands';
import { stepEconomy } from './systems/economy';
import { stepMovementAll } from './systems/players';
import { rollQuests, stepQuests } from './systems/quests';
import { spawnVehicle, stepVehicles } from './systems/vehicles';
import { BotBrain } from './systems/bots';
import {
  BTN, EMPTY_INPUT, type Command, type DroppedBag, type DuoId, type DuoState, type InputFrame, type PlayerId, type PlayerProfile,
  type PlayerState, type ShopState, type SimEvent, type VehicleState,
} from './types';
import { defaultWorld, type CollisionWorld } from './world';

export const DUO_COLORS = [0x3d8bff, 0xff4d4d, 0x3ddc84, 0xffb020];
const DUO_NAMES = ['Blue Duo', 'Red Duo', 'Green Duo', 'Gold Duo'];

export interface OfflineShopSeed {
  accountId: string;
  ownerName: string;
  level: number;
  business: PlayerProfile['business'];
  vault: number;
}

export interface SimOptions {
  seed?: number;
  world?: CollisionWorld;
  /** Fill empty duo slots with bots (§4.2). */
  bots?: boolean;
}

/** Edge-triggered buttons that must survive input frames being coalesced between ticks. */
const ONE_SHOT_BUTTONS = BTN.interact | BTN.withdraw | BTN.reload | BTN.jump;

export interface JoinSpec {
  accountId: string;
  name: string;
  isBot?: boolean;
  profile?: PlayerProfile;
  /** Join this duo if it has room (invite links). */
  preferDuo?: DuoId;
}

export function defaultProfile(accountId: string, name: string): PlayerProfile {
  return {
    accountId, name, cash: ECONOMY.startingCash, bank: ECONOMY.startingBank, shopLevel: 1, business: 'market', vault: 0,
    weapons: [...STARTING_WEAPONS], ammo: { ...STARTING_AMMO }, ownedVehicles: [...STARTING_VEHICLES], quests: [],
    offlineIncomeEnabled: true, kills: 0, deaths: 0, robberies: 0, tutorialStep: 0, playSeconds: 0,
  };
}

/**
 * Host-authoritative game simulation. Pure TypeScript: no DOM, no rendering (§4.1).
 * Runs in the browser on the host and headless in Node for tests and the balance simulator.
 */
export class Sim {
  readonly world: CollisionWorld;
  readonly rng: Rng;
  readonly dt = 1 / SIM.tickHz;
  time = 0;
  tick = 0;
  readonly players = new Map<PlayerId, PlayerState>();
  readonly duos: DuoState[];
  readonly shops: ShopState[] = [];
  readonly vehicles = new Map<number, VehicleState>();
  bags: DroppedBag[] = [];
  /** Events produced since the last drain. */
  events: SimEvent[] = [];
  readonly inputs = new Map<PlayerId, InputFrame>();
  /** Players whose current input frame has been through at least one tick. */
  private readonly inputSeen = new Set<PlayerId>();
  readonly brains = new Map<PlayerId, BotBrain>();
  private readonly commandQueue: { player: PlayerId; cmd: Command }[] = [];
  private nextPlayerId = 1;
  private nextVehicleId = 1;
  private nextBagId = 1;
  private nextShopId = 1;
  private botNameIndex = 0;
  readonly botsEnabled: boolean;
  /** Profiles of players that left, so the host can save them. */
  readonly departed: PlayerProfile[] = [];

  constructor(opts: SimOptions = {}) {
    this.world = opts.world ?? defaultWorld();
    this.rng = new Rng(opts.seed ?? 12345);
    this.botsEnabled = opts.bots ?? true;
    this.duos = DUO_NAMES.map((name, i) => ({ id: i, name, color: DUO_COLORS[i] ?? 0xffffff, members: [] }));
  }

  // ---------------------------------------------------------------- players

  addPlayer(spec: JoinSpec): PlayerState {
    const isBot = spec.isBot ?? false;
    const duo = this.pickDuo(spec.preferDuo, isBot);
    if (duo === null) throw new Error('Room is full');
    if (!isBot) this.evictBotFrom(duo);
    const profile = spec.profile ?? defaultProfile(spec.accountId, spec.name);
    const id = this.nextPlayerId++;
    const shop = this.claimLot(id, spec, profile, duo);
    const spawn = this.parkingPadFor(shop.lotId);
    const lot = this.world.lots.find((l) => l.lot.id === shop.lotId);
    // Spawn a few metres out from the shop door so the camera starts with a clear view.
    const sx = lot ? lot.doorX + (lot.approachX - lot.doorX) * 0.35 : 0, sz = lot ? lot.doorZ + (lot.approachZ - lot.doorZ) * 0.35 : 20;
    const p: PlayerState = {
      id, accountId: spec.accountId, name: spec.name, duo, isBot,
      x: sx, y: 0, z: sz, vx: 0, vy: 0, vz: 0, px: sx, py: 0, pz: sz, pyaw: 0,
      yaw: lot ? facingYaw(lot.lot.facing) : 0, aimYaw: 0, aimPitch: 0, onGround: true,
      health: CHARACTER.maxHealth, alive: true, respawnAt: 0, spawnProtectUntil: 0, lastHurtAt: -999, lastHurtBy: null,
      cash: profile.cash, bank: profile.bank, bag: 0,
      weapons: [...profile.weapons], ammo: { ...profile.ammo }, mag: {}, equipped: 0, nextFireAt: 0, reloadUntil: 0,
      vehicle: null, seat: -1, ownedVehicles: [...profile.ownedVehicles], activeVehicle: null,
      shopId: shop.id, quests: profile.quests.length ? profile.quests.map((q) => ({ ...q })) : [],
      robHistory: {}, kills: profile.kills, deaths: profile.deaths, robberies: profile.robberies, h2h: {}, robH2h: {},
      lastInputSeq: 0, lastButtons: 0, driveDistance: 0, incomeBoostUntil: 0, tutorialStep: profile.tutorialStep, connected: true,
    };
    for (const w of p.weapons) p.mag[w] = 0;
    // Load the first magazine from reserve ammo.
    for (const w of p.weapons) this.refillMag(p, w);
    this.players.set(id, p);
    this.duos[duo]?.members.push(id);
    if (!p.quests.length) p.quests = rollQuests(this, p);
    if (isBot) this.brains.set(id, new BotBrain(id, this.rng.next()));
    this.inputs.set(id, { ...EMPTY_INPUT, yaw: p.yaw });
    const starter = (p.ownedVehicles[0] ?? 'sedan') as VehicleId;
    if (spawn) {
      const v = spawnVehicle(this, starter, spawn.x, spawn.z, facingYaw(spawn.facing), id);
      p.activeVehicle = v.id;
    }
    if (this.botsEnabled && !isBot) this.fillBots();
    return p;
  }

  removePlayer(id: PlayerId): PlayerProfile | null {
    const p = this.players.get(id);
    if (!p) return null;
    const profile = this.profileOf(p);
    if (p.vehicle !== null) this.exitVehicle(p);
    if (p.bag > 0) this.dropBag(p.x, p.z, p.bag);
    for (const v of this.vehicles.values()) if (v.owner === id && v.seats.every((s) => s === null)) this.vehicles.delete(v.id);
    const duo = this.duos[p.duo];
    if (duo) duo.members = duo.members.filter((m) => m !== id);
    this.shops.splice(this.shops.findIndex((s) => s.id === p.shopId), 1);
    this.players.delete(id);
    this.inputs.delete(id);
    this.brains.delete(id);
    if (!p.isBot) this.departed.push(profile);
    if (this.botsEnabled && !this.suppressFill) this.fillBots();
    return p.isBot ? null : profile;
  }

  profileOf(p: PlayerState): PlayerProfile {
    const shop = this.shopOf(p);
    return {
      accountId: p.accountId, name: p.name, cash: Math.floor(p.cash), bank: Math.floor(p.bank),
      shopLevel: shop?.level ?? 1, business: shop?.business ?? 'market', vault: Math.floor(shop?.vault ?? 0),
      weapons: [...p.weapons], ammo: this.totalAmmo(p), ownedVehicles: [...p.ownedVehicles], quests: p.quests.map((q) => ({ ...q })),
      offlineIncomeEnabled: shop?.offlineIncomeEnabled ?? true, kills: p.kills, deaths: p.deaths, robberies: p.robberies,
      tutorialStep: p.tutorialStep, playSeconds: 0,
    };
  }

  private totalAmmo(p: PlayerState): PlayerProfile['ammo'] {
    const out: PlayerProfile['ammo'] = {};
    for (const w of p.weapons) out[w] = (p.ammo[w] ?? 0) + (p.mag[w] ?? 0);
    return out;
  }

  refillMag(p: PlayerState, w: PlayerState['weapons'][number]): void {
    const size = WEAPONS[w].magSize;
    const need = size - (p.mag[w] ?? 0);
    const take = Math.min(need, p.ammo[w] ?? 0);
    p.mag[w] = (p.mag[w] ?? 0) + take;
    p.ammo[w] = (p.ammo[w] ?? 0) - take;
  }

  /** Auto-pairing: humans prefer a duo with a lone human, then an all-bot duo, then an empty one. */
  private pickDuo(prefer: DuoId | undefined, isBot: boolean): DuoId | null {
    const humans = (d: DuoState) => d.members.filter((m) => !this.players.get(m)?.isBot).length;
    const full = (d: DuoState) => d.members.length >= ROOM_RULES.playersPerDuo;
    if (prefer !== undefined) {
      const d = this.duos[prefer];
      if (d && humans(d) < ROOM_RULES.playersPerDuo) return d.id;
    }
    if (isBot) {
      const d = this.duos.find((x) => !full(x) && x.members.length > 0) ?? this.duos.find((x) => !full(x));
      return d ? d.id : null;
    }
    const lone = this.duos.find((d) => humans(d) === 1 && d.members.length < ROOM_RULES.playersPerDuo + 1 && humans(d) < 2);
    if (lone) return lone.id;
    const botDuo = this.duos.find((d) => humans(d) === 0);
    return botDuo ? botDuo.id : null;
  }

  private suppressFill = false;

  private evictBotFrom(duo: DuoId): void {
    const d = this.duos[duo];
    if (!d) return;
    this.suppressFill = true;
    while (d.members.length >= ROOM_RULES.playersPerDuo) {
      const bot = d.members.find((m) => this.players.get(m)?.isBot);
      if (bot === undefined) break;
      this.removePlayer(bot);
    }
    this.suppressFill = false;
  }

  /** Bots fill every empty slot so rooms never feel empty (§1.1). */
  fillBots(): void {
    if (this.suppressFill) return;
    for (const d of this.duos) {
      while (d.members.length < ROOM_RULES.playersPerDuo) {
        const name = BOT_NAMES[this.botNameIndex++ % BOT_NAMES.length] ?? 'Bot';
        const humanLevel = this.averageHumanLevel();
        const profile = defaultProfile(`bot-${name}-${this.botNameIndex}`, name);
        profile.shopLevel = Math.max(1, Math.min(10, humanLevel + this.rng.int(-1, 1)));
        profile.vault = shopLevel(profile.shopLevel).vaultCap * this.rng.range(0.3, 0.8);
        profile.cash = 400 + profile.shopLevel * 200;
        profile.weapons = profile.shopLevel >= 3 ? ['pistol', 'smg'] : ['pistol'];
        profile.ammo = { pistol: 96, smg: 240 };
        this.addPlayer({ accountId: profile.accountId, name, isBot: true, profile, preferDuo: d.id });
      }
    }
  }

  private averageHumanLevel(): number {
    const lv = [...this.players.values()].filter((p) => !p.isBot).map((p) => this.shopOf(p)?.level ?? 1);
    return lv.length ? Math.round(lv.reduce((a, b) => a + b, 0) / lv.length) : 1;
  }

  // ---------------------------------------------------------------- shops

  private claimLot(owner: PlayerId, spec: JoinSpec, profile: PlayerProfile, duo: DuoId): ShopState {
    // Replace an offline shop if no lot is free.
    let lot = this.world.lots.find((l) => !this.shops.some((s) => s.lotId === l.lot.id));
    if (!lot) {
      const offline = this.shops.find((s) => s.offline);
      if (!offline) throw new Error('No free lot');
      this.shops.splice(this.shops.indexOf(offline), 1);
      lot = this.world.lots.find((l) => l.lot.id === offline.lotId);
    }
    if (!lot) throw new Error('No free lot');
    const shop: ShopState = {
      id: this.nextShopId++, lotId: lot.lot.id, owner, ownerAccountId: spec.accountId, ownerName: spec.name, ownerDuo: duo, offline: false,
      level: profile.shopLevel, business: profile.business, vault: profile.vault, robProgress: 0, robber: null, robbedUntil: 0,
      offlineIncomeEnabled: profile.offlineIncomeEnabled,
    };
    this.shops.push(shop);
    return shop;
  }

  /** Async raids (§5.3): offline players' shops fill free lots. */
  addOfflineShop(seed: OfflineShopSeed): ShopState | null {
    const lot = this.world.lots.find((l) => !this.shops.some((s) => s.lotId === l.lot.id));
    if (!lot) return null;
    const shop: ShopState = {
      id: this.nextShopId++, lotId: lot.lot.id, owner: null, ownerAccountId: seed.accountId, ownerName: seed.ownerName, ownerDuo: null,
      offline: true, level: seed.level, business: seed.business, vault: seed.vault, robProgress: 0, robber: null, robbedUntil: 0, offlineIncomeEnabled: true,
    };
    this.shops.push(shop);
    return shop;
  }

  shopOf(p: PlayerState): ShopState | undefined {
    return this.shops.find((s) => s.id === p.shopId);
  }

  lotOf(shop: ShopState) {
    return this.world.lots.find((l) => l.lot.id === shop.lotId);
  }

  parkingPadFor(lotId: string) {
    return MAP.pads.find((p) => p.kind === 'parking' && p.lotId === lotId);
  }

  shopIncomePerSecond(shop: ShopState): number {
    const def = shopLevel(shop.level);
    const owner = shop.owner !== null ? this.players.get(shop.owner) : undefined;
    const boost = owner && owner.incomeBoostUntil > this.time ? 2 : 1;
    const rate = shop.offline ? ECONOMY.offlineIncomeRate : 1;
    return (def.incomePerMinute * BUSINESS_TYPES[shop.business].incomeMultiplier * boost * rate) / 60;
  }

  // ---------------------------------------------------------------- input

  setInput(id: PlayerId, input: InputFrame): void {
    const p = this.players.get(id);
    if (!p) return;
    // Several input frames can arrive between two ticks; only the newest is kept, so carry over
    // one-shot presses from a frame the sim never saw. Otherwise a quick E tap can be lost.
    const prev = this.inputs.get(id);
    const carried = prev && !this.inputSeen.has(id) ? prev.buttons & ONE_SHOT_BUTTONS : 0;
    this.inputs.set(id, carried ? { ...input, buttons: input.buttons | carried } : input);
    this.inputSeen.delete(id);
    p.lastInputSeq = input.seq;
  }

  queueCommand(player: PlayerId, cmd: Command): void {
    this.commandQueue.push({ player, cmd });
  }

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------------------------------------------------------------- helpers used by systems

  dropBag(x: number, z: number, amount: number): void {
    if (amount <= 0) return;
    this.bags.push({ id: this.nextBagId++, x, z, amount: Math.floor(amount), expiresAt: this.time + 60 });
  }

  newVehicleId(): number {
    return this.nextVehicleId++;
  }

  exitVehicle(p: PlayerState): void {
    const v = p.vehicle !== null ? this.vehicles.get(p.vehicle) : undefined;
    if (v) {
      v.seats[p.seat] = null;
      const side = p.seat % 2 === 0 ? 1 : -1;
      const def = VEHICLES[v.kind];
      const rx = -Math.cos(v.yaw) * side, rz = Math.sin(v.yaw) * side;
      p.x = v.x + rx * (def.width / 2 + 0.9);
      p.z = v.z + rz * (def.width / 2 + 0.9);
      p.y = 0;
      this.emit({ type: 'exitVehicle', player: p.id, vehicle: v.id });
    }
    p.vehicle = null;
    p.seat = -1;
  }

  kill(victim: PlayerState, killer: PlayerState | null, weapon: Parameters<typeof killPlayer>[3]): void {
    killPlayer(this, victim, killer, weapon);
  }

  // ---------------------------------------------------------------- step

  step(): void {
    const dt = this.dt;
    const eventStart = this.events.length;
    for (const p of this.players.values()) { p.px = p.x; p.py = p.y; p.pz = p.z; p.pyaw = p.yaw; }
    for (const v of this.vehicles.values()) { v.px = v.x; v.pz = v.z; v.pyaw = v.yaw; }

    const cmds = this.commandQueue.splice(0);
    for (const { player, cmd } of cmds) {
      const p = this.players.get(player);
      if (p) applyCommand(this, p, cmd);
    }

    for (const brain of this.brains.values()) brain.update(this, dt);

    stepMovementAll(this, dt);
    stepVehicles(this, dt);
    stepCombat(this, dt);
    stepEconomy(this, dt);
    stepQuests(this, eventStart);

    for (const p of this.players.values()) {
      p.lastButtons = this.inputs.get(p.id)?.buttons ?? 0;
      this.inputSeen.add(p.id);
    }
    this.time += dt;
    this.tick++;
  }
}
