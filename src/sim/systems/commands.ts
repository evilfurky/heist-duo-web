import { BUSINESS_TYPES } from '../../content/businessTypes';
import { ECONOMY } from '../../content/economy';
import { MAP, facingYaw } from '../../content/map';
import { MAX_SHOP_LEVEL, shopLevel } from '../../content/shopLevels';
import { VEHICLE_RULES, VEHICLES } from '../../content/vehicles';
import { WEAPONS } from '../../content/weapons';
import { REWARDS } from '../../content/adPlacements';
import { dist2 } from '../math';
import type { Sim } from '../Sim';
import type { Command, PlayerState } from '../types';
import { withdraw } from './economy';
import { spawnVehicle } from './vehicles';

const padNear = (p: PlayerState, kind: string, radius = ECONOMY.shopPadRadius) =>
  MAP.pads.some((pad) => pad.kind === kind && dist2(p.x, p.z, pad.x, pad.z) < radius ** 2);

function spend(sim: Sim, p: PlayerState, cost: number, item: string, from: 'cash' | 'bank'): boolean {
  if (cost < 0 || p[from] < cost) {
    sim.emit({ type: 'notice', player: p.id, text: from === 'cash' ? 'Not enough cash. Withdraw at the bank.' : 'Not enough money in the bank.' });
    return false;
  }
  p[from] -= cost;
  sim.emit({ type: 'purchase', player: p.id, item, cost });
  return true;
}

/** Applies a validated client command. Every purchase is checked here (host authority). */
export function applyCommand(sim: Sim, p: PlayerState, cmd: Command): void {
  switch (cmd.type) {
    case 'equip':
      if (cmd.slot >= 0 && cmd.slot < p.weapons.length && p.reloadUntil === 0) p.equipped = cmd.slot;
      return;
    case 'buyWeapon': {
      const w = WEAPONS[cmd.weapon];
      if (!w || p.weapons.includes(w.id) || !padNear(p, 'gunShop')) return;
      if (!spend(sim, p, w.price, `weapon:${w.id}`, 'cash')) return;
      p.weapons.push(w.id);
      p.ammo[w.id] = (p.ammo[w.id] ?? 0) + w.ammoPack;
      p.mag[w.id] = 0;
      sim.refillMag(p, w.id);
      p.equipped = p.weapons.length - 1;
      return;
    }
    case 'buyAmmo': {
      const w = WEAPONS[cmd.weapon];
      if (!w || !p.weapons.includes(w.id) || !padNear(p, 'gunShop')) return;
      if (!spend(sim, p, w.ammoPrice, `ammo:${w.id}`, 'cash')) return;
      p.ammo[w.id] = (p.ammo[w.id] ?? 0) + w.ammoPack;
      return;
    }
    case 'buyVehicle': {
      const v = VEHICLES[cmd.vehicle];
      if (!v || p.ownedVehicles.includes(v.id) || !padNear(p, 'vehicleShop')) return;
      if (!spend(sim, p, v.price, `vehicle:${v.id}`, 'bank')) return;
      p.ownedVehicles.push(v.id);
      replaceActiveVehicle(sim, p, v.id, MAP.pads.find((x) => x.kind === 'vehicleShop'));
      return;
    }
    case 'spawnVehicle': {
      const pad = MAP.pads.find((x) => x.id === cmd.padId);
      if (!pad || !p.ownedVehicles.includes(cmd.vehicle) || dist2(p.x, p.z, pad.x, pad.z) > (pad.radius + 3) ** 2) return;
      replaceActiveVehicle(sim, p, cmd.vehicle, pad);
      return;
    }
    case 'callCar': {
      if (p.vehicle !== null || !p.alive) return;
      if (!spend(sim, p, ECONOMY.callCarCost, 'callCar', 'cash')) return;
      const kind = (p.activeVehicle !== null ? sim.vehicles.get(p.activeVehicle)?.kind : undefined) ?? p.ownedVehicles[0] ?? 'sedan';
      if (p.activeVehicle !== null) {
        const v = sim.vehicles.get(p.activeVehicle);
        if (v && v.seats.some((s) => s !== null)) return;
        sim.vehicles.delete(p.activeVehicle);
      }
      const d = VEHICLE_RULES.callCarDistance;
      const x = p.x + Math.sin(p.yaw) * d, z = p.z + Math.cos(p.yaw) * d;
      const spot = findClearSpot(sim, x, z, p.x, p.z);
      p.activeVehicle = spawnVehicle(sim, kind, spot.x, spot.z, p.yaw, p.id).id;
      return;
    }
    case 'upgradeShop': {
      const shop = sim.shopOf(p);
      if (!shop || shop.level >= MAX_SHOP_LEVEL) return;
      const next = shopLevel(shop.level + 1);
      if (!spend(sim, p, next.upgradeCost, `upgrade:${next.level}`, 'bank')) return;
      shop.level = next.level;
      sim.emit({ type: 'upgrade', player: p.id, shop: shop.id, level: shop.level });
      return;
    }
    case 'setBusiness': {
      const shop = sim.shopOf(p);
      const def = BUSINESS_TYPES[cmd.business];
      if (!shop || !def || shop.business === def.id || shop.level < def.unlockLevel) return;
      if (!spend(sim, p, def.switchCost, `business:${def.id}`, 'bank')) return;
      shop.business = def.id;
      sim.emit({ type: 'business', player: p.id, shop: shop.id, business: def.id });
      return;
    }
    case 'withdraw':
      if (dist2(p.x, p.z, MAP.pads.find((x) => x.kind === 'bankDeposit')?.x ?? 0, MAP.pads.find((x) => x.kind === 'bankDeposit')?.z ?? 0) < ECONOMY.bankWithdrawRadius ** 2) withdraw(sim, p, cmd.amount);
      return;
    case 'toggleOfflineIncome': {
      const shop = sim.shopOf(p);
      if (shop) shop.offlineIncomeEnabled = !shop.offlineIncomeEnabled;
      return;
    }
    case 'ping':
      sim.emit({ type: 'ping', player: p.id, kind: cmd.kind.slice(0, 16), x: p.x, z: p.z });
      return;
    case 'tutorial':
      if (cmd.step > p.tutorialStep && cmd.step <= 100) p.tutorialStep = cmd.step;
      return;
    case 'reward':
      // Rewarded ads are disabled in the Basic launch; the host only accepts this when ads are on.
      if (cmd.kind === 'incomeBoost') p.incomeBoostUntil = sim.time + REWARDS.incomeBoostSeconds;
      return;
  }
}

function replaceActiveVehicle(sim: Sim, p: PlayerState, kind: keyof typeof VEHICLES, pad: (typeof MAP.pads)[number] | undefined): void {
  if (!pad) return;
  if (p.activeVehicle !== null) {
    const old = sim.vehicles.get(p.activeVehicle);
    if (old && old.seats.every((s) => s === null)) sim.vehicles.delete(old.id);
  }
  const dir = facingYaw(pad.facing);
  const x = pad.x + Math.sin(dir) * 5, z = pad.z + Math.cos(dir) * 5;
  const spot = findClearSpot(sim, x, z, pad.x, pad.z);
  p.activeVehicle = spawnVehicle(sim, kind, spot.x, spot.z, dir, p.id).id;
}

function findClearSpot(sim: Sim, x: number, z: number, fallbackX: number, fallbackZ: number): { x: number; z: number } {
  const tmp = { x: 0, z: 0, nx: 0, nz: 0 };
  for (const r of [0, 2, 4, 6]) {
    for (let a = 0; a < 8; a++) {
      const cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r;
      if (!sim.world.resolveCircle(cx, cz, 2.6, 0, 2, tmp)) return { x: cx, z: cz };
    }
  }
  return { x: fallbackX, z: fallbackZ };
}
