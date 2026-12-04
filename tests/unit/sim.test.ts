import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../../src/content/economy';
import { shopLevel } from '../../src/content/shopLevels';
import { CHARACTER } from '../../src/content/tuning';
import { COMBAT, WEAPONS } from '../../src/content/weapons';
import { spreadFor } from '../../src/sim/systems/combat';
import { bankPad } from '../../src/sim/systems/economy';
import { BTN, hold, makeSim, place, run } from './helpers';

describe('character movement', () => {
  it('walks forward along the camera yaw and collides with buildings', () => {
    const sim = makeSim();
    const p = sim.addPlayer({ accountId: 'a', name: 'A' });
    place(p, 0, 20);
    hold(sim, p, { forward: 1, yaw: 0 });
    run(sim, 1);
    expect(p.z).toBeGreaterThan(25);
    expect(Math.abs(p.x)).toBeLessThan(0.5);
    // Walk into the bank (box from z -14 to 6): must stop at its front face.
    place(p, 0, 9);
    hold(sim, p, { forward: 1, yaw: Math.PI });
    run(sim, 2);
    expect(p.z).toBeGreaterThan(6 + CHARACTER.radius - 0.05);
  });

  it('jumps and lands', () => {
    const sim = makeSim();
    const p = sim.addPlayer({ accountId: 'a', name: 'A' });
    place(p, 0, 20);
    hold(sim, p, { buttons: BTN.jump });
    sim.step();
    hold(sim, p, {});
    run(sim, 0.2);
    expect(p.y).toBeGreaterThan(0.5);
    run(sim, 1.5);
    expect(p.y).toBe(0);
    expect(p.onGround).toBe(true);
  });
});

describe('robbery loop', () => {
  it('robs an enemy shop, carries the bag, deposits at the bank', () => {
    const sim = makeSim();
    const robber = sim.addPlayer({ accountId: 'r', name: 'Robber' });
    const owner = sim.addPlayer({ accountId: 'o', name: 'Owner', preferDuo: 1 });
    expect(owner.duo).not.toBe(robber.duo);
    place(owner, 100, 100);
    const shop = sim.shopOf(owner);
    if (!shop) throw new Error('no shop');
    shop.vault = 1000;
    const lot = sim.lotOf(shop);
    if (!lot) throw new Error('no lot');
    place(robber, lot.registerX, lot.registerZ);
    const secs = ECONOMY.robBaseSeconds * shopLevel(shop.level).securityMultiplier;
    run(sim, secs + 0.2);
    const loot = Math.floor(1000 * ECONOMY.robVaultShare);
    expect(robber.bag).toBeGreaterThanOrEqual(loot);
    expect(shop.robbedUntil).toBeGreaterThan(sim.time);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === 'robbed' && e.questCredit)).toBe(true);
    const bank0 = robber.bank;
    const bag = robber.bag;
    place(robber, bankPad.x, bankPad.z);
    sim.step();
    expect(robber.bag).toBe(0);
    expect(robber.bank).toBe(bank0 + Math.floor(bag));
  });

  it('owner in the circle blocks the robbery', () => {
    const sim = makeSim();
    const robber = sim.addPlayer({ accountId: 'r', name: 'Robber' });
    const owner = sim.addPlayer({ accountId: 'o', name: 'Owner', preferDuo: 1 });
    const shop = sim.shopOf(owner)!;
    const lot = sim.lotOf(shop)!;
    place(robber, lot.registerX + 0.5, lot.registerZ);
    place(owner, lot.registerX - 0.5, lot.registerZ);
    run(sim, 20);
    expect(robber.bag).toBe(0);
  });

  it('re-robbing within 5 minutes gives no quest credit', () => {
    const sim = makeSim();
    const robber = sim.addPlayer({ accountId: 'r', name: 'Robber' });
    const owner = sim.addPlayer({ accountId: 'o', name: 'Owner', preferDuo: 1 });
    place(owner, 100, 100);
    const shop = sim.shopOf(owner)!;
    const lot = sim.lotOf(shop)!;
    place(robber, lot.registerX, lot.registerZ);
    run(sim, 12);
    sim.drainEvents();
    shop.robbedUntil = 0; // skip the shop cooldown, keep the quest window
    run(sim, 12);
    const second = sim.drainEvents().find((e) => e.type === 'robbed');
    expect(second && second.type === 'robbed' && second.questCredit).toBe(false);
  });

  it('owner collects the vault into the bank at their register', () => {
    const sim = makeSim();
    const owner = sim.addPlayer({ accountId: 'o', name: 'Owner', preferDuo: 1 });
    const shop = sim.shopOf(owner)!;
    shop.vault = 500;
    const lot = sim.lotOf(shop)!;
    const bank0 = owner.bank;
    place(owner, lot.registerX, lot.registerZ);
    sim.step();
    expect(owner.bank).toBeGreaterThanOrEqual(bank0 + 500);
    expect(shop.vault).toBeLessThan(1);
  });
});

describe('shops and economy', () => {
  it('upgrades the shop from the bank and unlocks business types', () => {
    const sim = makeSim();
    const p = sim.addPlayer({ accountId: 'a', name: 'A' });
    const shop = sim.shopOf(p)!;
    p.bank = 100000;
    sim.queueCommand(p.id, { type: 'setBusiness', business: 'bookstore' });
    sim.step();
    expect(shop.business).toBe('market'); // locked until level 3
    sim.queueCommand(p.id, { type: 'upgradeShop' });
    sim.queueCommand(p.id, { type: 'upgradeShop' });
    sim.step();
    expect(shop.level).toBe(3);
    expect(p.bank).toBe(100000 - shopLevel(2).upgradeCost - shopLevel(3).upgradeCost);
    sim.queueCommand(p.id, { type: 'setBusiness', business: 'bookstore' });
    sim.step();
    expect(shop.business).toBe('bookstore');
  });

  it('shop income fills the vault up to its cap', () => {
    const sim = makeSim();
    const p = sim.addPlayer({ accountId: 'a', name: 'A' });
    place(p, 100, 100);
    const shop = sim.shopOf(p)!;
    shop.vault = 0;
    run(sim, 60);
    expect(shop.vault).toBeCloseTo(shopLevel(1).incomePerMinute, -1);
    run(sim, 60 * 30);
    expect(shop.vault).toBe(shopLevel(1).vaultCap);
  });

  it('buys weapons only at the gun shop pad, with cash', () => {
    const sim = makeSim();
    const p = sim.addPlayer({ accountId: 'a', name: 'A' });
    p.cash = 5000;
    sim.queueCommand(p.id, { type: 'buyWeapon', weapon: 'smg' });
    sim.step();
    expect(p.weapons).not.toContain('smg');
    place(p, 60, 4);
    sim.queueCommand(p.id, { type: 'buyWeapon', weapon: 'smg' });
    sim.step();
    expect(p.weapons).toContain('smg');
    expect(p.cash).toBe(5000 - WEAPONS.smg.price);
  });

  it('withdraws cash at the bank with the key press', () => {
    const sim = makeSim();
    const p = sim.addPlayer({ accountId: 'a', name: 'A' });
    p.bank = 2500;
    p.cash = 0;
    place(p, bankPad.x, bankPad.z + 2);
    hold(sim, p, { buttons: BTN.withdraw });
    sim.step();
    expect(p.cash).toBe(ECONOMY.withdrawStep);
    expect(p.bank).toBe(2500 - ECONOMY.withdrawStep);
  });
});

describe('combat', () => {
  it('hitscan damages and kills an enemy, drops their bag, respawns at hospital', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const b = sim.addPlayer({ accountId: 'b', name: 'B', preferDuo: 1 });
    place(a, 0, 20);
    place(b, 0, 30);
    b.bag = 300;
    a.ammo.pistol = 999;
    let fire = false;
    run(sim, 2.5, () => { fire = !fire; hold(sim, a, { aimYaw: 0, aimPitch: 0, buttons: fire ? BTN.fire : 0 }); });
    expect(b.alive).toBe(false);
    expect(a.kills).toBe(1);
    expect(sim.bags.some((x) => x.amount === 300)).toBe(true);
    hold(sim, a, {});
    run(sim, CHARACTER.respawnSeconds + 0.2);
    expect(b.alive).toBe(true);
    expect(Math.hypot(b.x + 60, b.z - 10)).toBeLessThan(10);
    expect(b.health).toBe(CHARACTER.maxHealth);
  });

  it('health regenerates only after a quiet period', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    place(a, 0, 20);
    a.health = 40;
    a.lastHurtAt = sim.time;
    run(sim, COMBAT.regenDelay - 0.5);
    expect(a.health).toBe(40);
    run(sim, 2);
    expect(a.health).toBeGreaterThan(40);
    run(sim, 10);
    expect(a.health).toBe(CHARACTER.maxHealth);
  });

  it('spread is wider when moving or airborne and tighter when aiming', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    place(a, 0, 20);
    const still = spreadFor(a, 'rifle', 0);
    expect(still).toBeCloseTo(WEAPONS.rifle.spread);
    expect(spreadFor(a, 'rifle', BTN.aim)).toBeLessThan(still);
    a.vx = CHARACTER.walkSpeed;
    expect(spreadFor(a, 'rifle', 0)).toBeGreaterThan(still * 1.5);
    a.onGround = false;
    expect(spreadFor(a, 'rifle', 0)).toBeGreaterThan(still * 3);
  });

  it('a human duo vs a bot duo firefight: bots fight back and someone goes down', () => {
    const sim = makeSim(true);
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const b = sim.addPlayer({ accountId: 'b', name: 'B', preferDuo: a.duo });
    const enemies = [...sim.players.values()].filter((p) => p.isBot && p.duo !== a.duo).slice(0, 2);
    expect(enemies).toHaveLength(2);
    // Open road crossing; all four within 15 m, spawn protection over.
    place(a, -30, 30); place(b, -28, 31);
    place(enemies[0]!, -30, 42); place(enemies[1]!, -28, 43);
    for (const p of [a, b, ...enemies]) { p.spawnProtectUntil = 0; p.ammo.pistol = 999; }
    // Tougher bots so they live long enough to react (2 humans focus-fire one at a time).
    for (const e of enemies) e.health = 300;
    let fire = false;
    let enemyShots = 0;
    let downs = 0;
    let humansHit = 0;
    for (let i = 0; i < 30 * 12; i++) {
      fire = !fire;
      for (const h of [a, b]) {
        const t = enemies.find((e) => e.alive) ?? enemies[0]!;
        const dx = t.x - h.x, dz = t.z - h.z;
        hold(sim, h, { aimYaw: Math.atan2(dx, dz), aimPitch: Math.atan2(t.y + 1.2 - (h.y + CHARACTER.eyeHeight), Math.hypot(dx, dz)), buttons: fire ? BTN.fire : 0 });
      }
      sim.step();
      for (const e of sim.drainEvents()) {
        if (e.type === 'shot' && enemies.some((x) => x.id === e.shooter)) enemyShots++;
        if (e.type === 'kill') downs++;
        if (e.type === 'damage' && (e.target === a.id || e.target === b.id)) humansHit++;
      }
    }
    expect(enemyShots).toBeGreaterThan(0);
    expect(humansHit).toBeGreaterThan(0);
    expect(downs).toBeGreaterThan(0);
  });

  it('friendly fire is off', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const b = sim.addPlayer({ accountId: 'b', name: 'B', preferDuo: a.duo });
    expect(b.duo).toBe(a.duo);
    place(a, 0, 20);
    place(b, 0, 30);
    let fire = false;
    run(sim, 3, () => { fire = !fire; hold(sim, a, { aimYaw: 0, aimPitch: 0, buttons: fire ? BTN.fire : 0 }); });
    expect(b.health).toBe(CHARACTER.maxHealth);
  });

  it('reloads from reserve ammo', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    a.mag.pistol = 0;
    a.ammo.pistol = 30;
    hold(sim, a, { buttons: BTN.reload });
    run(sim, WEAPONS.pistol.reloadSeconds + 0.1);
    expect(a.mag.pistol).toBe(WEAPONS.pistol.magSize);
    expect(a.ammo.pistol).toBe(30 - WEAPONS.pistol.magSize);
  });
});

describe('vehicles', () => {
  it('enters with E in fixed seat order (driver first) and drives', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const b = sim.addPlayer({ accountId: 'b', name: 'B', preferDuo: a.duo });
    const car = sim.vehicles.get(a.activeVehicle!)!;
    place(a, car.x + 2, car.z);
    place(b, car.x - 2, car.z);
    hold(sim, a, { buttons: BTN.interact });
    hold(sim, b, { buttons: BTN.interact });
    sim.step();
    expect(car.seats[0]).toBe(a.id);
    expect(car.seats[1]).toBe(b.id);
    hold(sim, a, { forward: 1 });
    hold(sim, b, {});
    const x0 = car.x, z0 = car.z;
    run(sim, 1.5);
    expect(Math.hypot(car.x - x0, car.z - z0)).toBeGreaterThan(5);
    expect(Math.hypot(b.x - car.x, b.z - car.z)).toBeLessThan(2);
    hold(sim, a, { buttons: BTN.interact });
    sim.step();
    expect(a.vehicle).toBeNull();
  });

  it('enemies cannot enter a car owned by another duo', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const e = sim.addPlayer({ accountId: 'e', name: 'E', preferDuo: 1 });
    const car = sim.vehicles.get(a.activeVehicle!)!;
    place(e, car.x + 2, car.z);
    hold(sim, e, { buttons: BTN.interact });
    sim.step();
    expect(e.vehicle).toBeNull();
  });

  it('call your car costs cash and brings the car', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    place(a, 0, 25);
    a.cash = 1000;
    sim.queueCommand(a.id, { type: 'callCar' });
    sim.step();
    const car = sim.vehicles.get(a.activeVehicle!)!;
    expect(Math.hypot(car.x - a.x, car.z - a.z)).toBeLessThan(12);
    expect(a.cash).toBe(1000 - ECONOMY.callCarCost);
  });
});

describe('rooms', () => {
  it('a quick E tap is not lost when two input frames arrive in one tick', () => {
    const sim = makeSim();
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const car = sim.vehicles.get(a.activeVehicle!)!;
    place(a, car.x + 2, car.z);
    sim.step();
    hold(sim, a, { buttons: BTN.interact });
    hold(sim, a, {}); // released before the host ticked
    sim.step();
    expect(a.vehicle).toBe(car.id);
  });

  it('handbrake makes the car slide sideways and turn tighter', () => {
    const drive = (handbrake: boolean) => {
      const sim = makeSim();
      const a = sim.addPlayer({ accountId: 'a', name: 'A' });
      const car = sim.vehicles.get(a.activeVehicle!)!;
      // Open stretch of road at z = 30, heading +X.
      car.x = car.px = -70; car.z = car.pz = 30; car.yaw = car.pyaw = Math.PI / 2; car.speed = 22; car.slip = 0;
      place(a, car.x, car.z + 2);
      hold(sim, a, { buttons: BTN.interact });
      sim.step();
      expect(car.seats[0]).toBe(a.id);
      let maxSlip = 0;
      const yaw0 = car.yaw;
      hold(sim, a, { forward: 1, right: 1, buttons: handbrake ? BTN.jump : 0 });
      run(sim, 0.8, () => { maxSlip = Math.max(maxSlip, Math.abs(car.slip)); });
      return { maxSlip, turned: Math.abs(car.yaw - yaw0) };
    };
    const grip = drive(false);
    const drift = drive(true);
    expect(drift.maxSlip).toBeGreaterThan(3);
    expect(drift.maxSlip).toBeGreaterThan(grip.maxSlip * 2);
    expect(drift.turned).toBeGreaterThan(grip.turned);
  });

  it('a bot partner rides along as passenger and gets out with you', () => {
    const sim = makeSim(true);
    const a = sim.addPlayer({ accountId: 'a', name: 'A' });
    const bot = [...sim.players.values()].find((p) => p.isBot && p.duo === a.duo)!;
    expect(bot).toBeDefined();
    const car = sim.vehicles.get(a.activeVehicle!)!;
    place(a, car.x + 2, car.z);
    place(bot, car.x - 6, car.z);
    hold(sim, a, { buttons: BTN.interact });
    sim.step();
    hold(sim, a, {});
    expect(car.seats[0]).toBe(a.id);
    run(sim, 3);
    expect(bot.vehicle).toBe(car.id);
    hold(sim, a, { buttons: BTN.interact });
    sim.step();
    hold(sim, a, {});
    run(sim, 1);
    expect(bot.vehicle).toBeNull();
  });

  it('fills empty duo slots with bots and replaces a bot when a human joins', () => {
    const sim = makeSim(true);
    sim.addPlayer({ accountId: 'a', name: 'A' });
    expect(sim.players.size).toBe(8);
    expect([...sim.players.values()].filter((p) => p.isBot)).toHaveLength(7);
    const b = sim.addPlayer({ accountId: 'b', name: 'B' });
    expect(sim.players.size).toBe(8);
    // Second human is paired with the first (auto-pairing).
    expect(b.duo).toBe(sim.players.get(1)?.duo);
    expect(sim.shops.length).toBeLessThanOrEqual(12);
  });
});
