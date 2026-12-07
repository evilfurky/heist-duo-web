import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameClient } from '../../src/net/GameClient';
import type { Transport } from '../../src/net/Transport';

/**
 * Cars must move evenly every rendered frame. Snapshots reach the client on frame boundaries
 * (a 30 Hz sim under a 60 or 144 Hz display), so the render clock must not jump with them.
 */
function speeds(fps: number, jitterMs: number, interpDelay: number): number[] {
  let t = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => t);
  const transport = { onMessage: () => () => undefined, onHostLost: () => () => undefined } as unknown as Transport;
  const client = new GameClient(transport, { accountId: 'a', name: 'A', profile: null });
  client.interpDelay = interpDelay;
  const feed = (client as unknown as { onSnapshot(s: unknown): void }).onSnapshot.bind(client);
  const carSpeed = 30; // m/s
  let simTime = 0, tick = 0, acc = 0, last = t;
  let rnd = 7;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const xs: { x: number; t: number }[] = [];
  for (let f = 0; f < 600; f++) {
    const dt = 1000 / fps + (rand() * 2 - 1) * jitterMs;
    t += dt;
    acc += (t - last) / 1000; last = t;
    let stepped = false;
    while (acc >= 1 / 30) { acc -= 1 / 30; tick++; simTime = tick / 30; stepped = true; }
    if (stepped) feed({ tick, time: simTime, players: [], vehicles: [{ id: 1, kind: 'sedan', x: simTime * carSpeed, z: 0, yaw: 0, speed: carSpeed, steer: 0, slip: 0, wrecked: false, owner: 0, seats: [] }], self: null, duos: [], shops: [], bags: [] });
    const v = client.view(t)?.vehicles[0];
    if (v && f > 60) xs.push({ x: v.x, t });
  }
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push((xs[i]!.x - xs[i - 1]!.x) / ((xs[i]!.t - xs[i - 1]!.t) / 1000));
  return out;
}

afterEach(() => vi.restoreAllMocks());

describe('render clock smoothness', () => {
  for (const [fps, jitter] of [[60, 1.5], [144, 1], [75, 2]] as const) {
    it(`a 30 m/s car moves evenly at ${fps} fps (solo delay)`, () => {
      const s = speeds(fps, jitter, 1 / 30);
      const worst = Math.max(...s.map((v) => Math.abs(v - 30)));
      expect(worst).toBeLessThan(3); // under 10% speed wobble frame to frame
    });
  }
  it('also with the network delay', () => {
    const s = speeds(60, 3, 0.1);
    expect(Math.max(...s.map((v) => Math.abs(v - 30)))).toBeLessThan(3);
  });
});
