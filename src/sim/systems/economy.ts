import { ECONOMY } from '../../content/economy';
import { shopLevel } from '../../content/shopLevels';
import { MAP } from '../../content/map';
import { dist2 } from '../math';
import type { Sim } from '../Sim';
import { BTN, EMPTY_INPUT, type PlayerState, type ShopState } from '../types';
import { pressed } from './players';

const BANK_PAD = MAP.pads.find((p) => p.kind === 'bankDeposit') ?? { x: 0, z: 10, radius: 4 };

export const bankPad = BANK_PAD;

/** Shop income, robberies, bank deposit/withdraw, owner vault collection, dropped bags. */
export function stepEconomy(sim: Sim, dt: number): void {
  for (const shop of sim.shops) {
    const cap = shopLevel(shop.level).vaultCap;
    if (shop.vault < cap) shop.vault = Math.min(cap, shop.vault + sim.shopIncomePerSecond(shop) * dt);
    stepRobbery(sim, shop, dt);
  }
  for (const p of sim.players.values()) {
    if (!p.alive) continue;
    const input = sim.inputs.get(p.id) ?? EMPTY_INPUT;
    const nearBank = dist2(p.x, p.z, BANK_PAD.x, BANK_PAD.z);
    if (p.bag > 0 && nearBank < ECONOMY.bankDepositRadius ** 2) {
      const amount = Math.floor(p.bag);
      p.bank += amount;
      p.bag = 0;
      sim.emit({ type: 'deposit', player: p.id, amount });
    }
    if (pressed(p, input.buttons, BTN.withdraw) && nearBank < ECONOMY.bankWithdrawRadius ** 2) withdraw(sim, p, ECONOMY.withdrawStep);
    collectOwnVault(sim, p);
    pickUpBags(sim, p);
  }
  if (sim.bags.length) sim.bags = sim.bags.filter((b) => b.amount > 0 && b.expiresAt > sim.time);
}

export function withdraw(sim: Sim, p: PlayerState, amount: number): void {
  const a = Math.floor(Math.min(amount, p.bank));
  if (a <= 0) return;
  p.bank -= a;
  p.cash += a;
  sim.emit({ type: 'withdraw', player: p.id, amount: a });
}

function inRegister(sim: Sim, shop: ShopState, p: PlayerState): boolean {
  const lot = sim.lotOf(shop);
  if (!lot || !p.alive || p.vehicle !== null) return false;
  return dist2(p.x, p.z, lot.registerX, lot.registerZ) < lot.registerRadius ** 2 && p.y < 2;
}

function collectOwnVault(sim: Sim, p: PlayerState): void {
  const shop = sim.shopOf(p);
  if (!shop || shop.vault < 1 || !inRegister(sim, shop, p)) return;
  const amount = Math.floor(shop.vault);
  shop.vault -= amount;
  p.bank += amount;
  sim.emit({ type: 'collect', player: p.id, amount });
}

function stepRobbery(sim: Sim, shop: ShopState, dt: number): void {
  if (shop.robbedUntil > sim.time) { shop.robProgress = 0; shop.robber = null; return; }
  const robbers: PlayerState[] = [];
  let defended = false;
  for (const p of sim.players.values()) {
    if (!inRegister(sim, shop, p)) continue;
    if (shop.ownerDuo !== null && p.duo === shop.ownerDuo) defended = true;
    else robbers.push(p);
  }
  if (robbers.length === 0 || defended) {
    shop.robProgress = Math.max(0, shop.robProgress - ECONOMY.robDecayPerSecond * dt);
    if (shop.robProgress === 0) shop.robber = null;
    return;
  }
  const lead = robbers.find((r) => r.id === shop.robber) ?? robbers[0];
  if (!lead) return;
  if (shop.robber !== lead.id) {
    shop.robber = lead.id;
    sim.emit({ type: 'robStart', robber: lead.id, shop: shop.id });
  }
  const sameDuo = robbers.filter((r) => r.duo === lead.duo).length;
  const duoBonus = sameDuo >= 2 ? 1.5 : 1;
  shop.robProgress += (dt / (ECONOMY.robBaseSeconds * shopLevel(shop.level).securityMultiplier)) * duoBonus;
  if (shop.robProgress >= 1) completeRobbery(sim, shop, lead);
}

function completeRobbery(sim: Sim, shop: ShopState, robber: PlayerState): void {
  const loot = Math.floor(Math.max(ECONOMY.robMinLoot, shop.vault * ECONOMY.robVaultShare));
  shop.vault = Math.max(0, shop.vault - loot);
  shop.robProgress = 0;
  shop.robber = null;
  shop.robbedUntil = sim.time + ECONOMY.shopRobbedCooldownSeconds;
  robber.bag += loot;
  robber.robberies++;
  const last = robber.robHistory[shop.id];
  const questCredit = last === undefined || sim.time - last >= ECONOMY.reRobQuestCooldownSeconds;
  robber.robHistory[shop.id] = sim.time;
  if (shop.owner !== null) {
    const r = (robber.robH2h[shop.owner] ??= [0, 0]);
    r[0]++;
    const owner = sim.players.get(shop.owner);
    if (owner) (owner.robH2h[robber.id] ??= [0, 0])[1]++;
  }
  sim.emit({ type: 'robbed', robber: robber.id, shop: shop.id, amount: loot, owner: shop.owner, questCredit });
}

function pickUpBags(sim: Sim, p: PlayerState): void {
  if (p.vehicle !== null) return;
  for (const b of sim.bags) {
    if (b.amount <= 0) continue;
    if (dist2(p.x, p.z, b.x, b.z) < ECONOMY.bagPickupRadius ** 2) {
      p.bag += b.amount;
      sim.emit({ type: 'bagPickup', player: p.id, amount: b.amount });
      b.amount = 0;
    }
  }
}
