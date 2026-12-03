import { describe, expect, it } from 'vitest';
import { BroadcastChannelTransport } from '../../src/net/BroadcastChannelTransport';
import { GameClient } from '../../src/net/GameClient';
import { GameHost } from '../../src/net/GameHost';
import { LoopbackTransport } from '../../src/net/LoopbackTransport';
import { EMPTY_INPUT } from '../../src/sim/types';

const tick = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('loopback single-player', () => {
  it('every action goes through the transport: join, input, snapshot, command', async () => {
    const [h, c] = LoopbackTransport.pair(true);
    const saved: string[] = [];
    const host = new GameHost([h], { saveProfile: (p) => saved.push(p.accountId) }, { seed: 1 });
    await h.connect();
    await c.connect();
    const client = new GameClient(c, { accountId: 'me', name: 'Me', profile: null });
    client.start();
    await tick();
    expect(client.playerId).toBeGreaterThan(0);
    expect(host.sim.players.size).toBe(8); // 1 human + 7 bots
    for (let i = 0; i < 30; i++) {
      client.sendInput({ ...EMPTY_INPUT, seq: i + 1, forward: 1, yaw: 0 });
      await tick();
      host.update(1 / 30);
      await tick();
    }
    const snap = client.latest();
    expect(snap?.self?.id).toBe(client.playerId);
    expect(snap?.self?.ackSeq).toBeGreaterThan(20);
    const p = host.sim.players.get(client.playerId);
    expect(p && Math.hypot(p.vx, p.vz)).toBeGreaterThan(3);
    client.sendCommand({ type: 'ping', kind: 'here' });
    await tick();
    host.update(1 / 30);
    await tick();
    client.close();
    await tick();
    expect(saved).toContain('me');
    expect(h.stats().bytesOut).toBeGreaterThan(0);
  });
});

describe('BroadcastChannel two-tab co-op', () => {
  it('elects the first tab as host and lets the second tab join the same duo', async () => {
    const room = `test-${Math.random().toString(36).slice(2, 7)}`;
    const t1 = new BroadcastChannelTransport(room);
    await t1.connect();
    expect(t1.isHost()).toBe(true);
    const [lh, lc] = LoopbackTransport.pair();
    const host = new GameHost([lh, t1], {}, { seed: 2 });
    await lh.connect();
    const c1 = new GameClient(lc, { accountId: 'p1', name: 'P1', profile: null, preferDuo: 0 });
    c1.start();
    await tick();
    const t2 = new BroadcastChannelTransport(room);
    await t2.connect();
    expect(t2.isHost()).toBe(false);
    const c2 = new GameClient(t2, { accountId: 'p2', name: 'P2', profile: null, preferDuo: 0 });
    c2.start();
    for (let i = 0; i < 20 && c2.playerId < 0; i++) { host.update(1 / 30); await wait(20); }
    expect(c2.playerId).toBeGreaterThan(0);
    const p1 = host.sim.players.get(c1.playerId);
    const p2 = host.sim.players.get(c2.playerId);
    expect(p1?.duo).toBe(p2?.duo);
    for (let i = 0; i < 10; i++) { host.update(1 / 20); await wait(15); }
    expect(c2.latest()?.players.length).toBe(8);
    t2.close();
    t1.close();
  });
});
