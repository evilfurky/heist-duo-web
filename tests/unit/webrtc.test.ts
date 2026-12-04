import { describe, expect, it } from 'vitest';
import type { Signaling, SignalData } from '../../src/net/Signaling';
import { Emitter, type PeerId } from '../../src/net/Transport';
import { WebRtcTransport, type PeerConnectionCtor } from '../../src/net/WebRtcTransport';

/* ------------------------------------------------------------------ in-memory fakes */

/** Signaling hub: first peer to join is host; messages are delivered asynchronously. */
class FakeHub {
  host: PeerId | null = null;
  readonly peers = new Map<PeerId, FakeSignaling>();
}

class FakeSignaling implements Signaling {
  readonly signals = new Emitter<[PeerId, SignalData]>();
  readonly hellos = new Emitter<[PeerId]>();
  constructor(readonly localId: PeerId, private readonly hub: FakeHub) { hub.peers.set(localId, this); }
  async join(): Promise<PeerId> {
    if (!this.hub.host) this.hub.host = this.localId;
    else setTimeout(() => this.hub.peers.get(this.hub.host!)?.hellos.emit(this.localId), 0);
    return this.hub.host;
  }
  send(to: PeerId, data: SignalData): void { setTimeout(() => this.hub.peers.get(to)?.signals.emit(this.localId, data), 1); }
  onSignal(cb: (from: PeerId, data: SignalData) => void): () => void { return this.signals.on(cb); }
  onPeerHello(cb: (peer: PeerId) => void): () => void { return this.hellos.on(cb); }
  close(): void { this.hub.peers.delete(this.localId); }
}

/** Offer SDP carries an id so the answering side can find its partner connection. */
const registry = new Map<string, FakePC>();
let nextId = 1;

class FakeChannel {
  readyState: 'connecting' | 'open' | 'closed' = 'connecting';
  bufferedAmount = 0;
  partner: FakeChannel | null = null;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(readonly label: string, readonly lossy: boolean, private readonly dropEvery: number) {}
  private count = 0;
  send(data: string): void {
    if (this.readyState !== 'open') throw new Error('not open');
    this.count++;
    if (this.lossy && this.dropEvery > 0 && this.count % this.dropEvery === 0) return; // simulated packet loss
    const p = this.partner;
    setTimeout(() => p?.onmessage?.({ data }), 2);
  }
  open(): void { this.readyState = 'open'; this.onopen?.(); }
  close(): void { if (this.readyState === 'closed') return; this.readyState = 'closed'; this.onclose?.(); }
}

class FakePC {
  static dropEvery = 0;
  readonly id = `pc${nextId++}`;
  remoteDescription: { type: string; sdp: string } | null = null;
  connectionState = 'new';
  onicecandidate: ((e: { candidate: null }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ondatachannel: ((e: { channel: FakeChannel }) => void) | null = null;
  private readonly local: FakeChannel[] = [];
  private partner: FakePC | null = null;
  constructor(_config: unknown) { registry.set(this.id, this); }
  createDataChannel(label: string, opts: { ordered?: boolean }): FakeChannel {
    const c = new FakeChannel(label, opts.ordered === false, FakePC.dropEvery);
    this.local.push(c);
    return c;
  }
  async createOffer() { return { type: 'offer', sdp: this.id }; }
  async createAnswer() { return { type: 'answer', sdp: this.id }; }
  async setLocalDescription(_d: unknown) { /* no-op */ }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remoteDescription = d;
    const other = registry.get(d.sdp);
    if (!other) return;
    this.partner = other;
    if (d.type === 'answer') {
      // Offerer learns the answer: build the mirrored channels on the answerer and open both ends.
      other.partner = this;
      for (const c of this.local) {
        const mirror = new FakeChannel(c.label, c.lossy, 0);
        mirror.partner = c; c.partner = mirror;
        other.ondatachannel?.({ channel: mirror });
        setTimeout(() => { c.open(); mirror.open(); this.connectionState = other.connectionState = 'connected'; }, 3);
      }
    }
  }
  async addIceCandidate(_c: unknown) { /* no-op */ }
  close(): void {
    this.connectionState = 'closed';
    for (const c of this.local) { c.close(); c.partner?.close(); }
    const p = this.partner;
    this.partner = null;
    if (p && p.connectionState !== 'closed') { p.connectionState = 'closed'; p.onconnectionstatechange?.(); }
  }
}

const PC = FakePC as unknown as PeerConnectionCtor;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ tests */

describe('WebRtcTransport (mocked RTCPeerConnection)', () => {
  it('elects a host, connects two clients and routes reliable messages both ways', async () => {
    const hub = new FakeHub();
    const host = new WebRtcTransport(new FakeSignaling('H', hub), [], PC);
    const a = new WebRtcTransport(new FakeSignaling('A', hub), [], PC);
    const b = new WebRtcTransport(new FakeSignaling('B', hub), [], PC);
    const joined: string[] = [];
    host.onPeerJoin((p) => joined.push(p));
    await host.connect();
    await Promise.all([a.connect(), b.connect()]);
    expect(host.isHost()).toBe(true);
    expect(a.isHost()).toBe(false);
    expect(a.hostId()).toBe('H');
    await wait(10);
    expect(joined.sort()).toEqual(['A', 'B']);

    const atHost: [string, unknown][] = [];
    const atA: unknown[] = [];
    host.onMessage((f, m) => atHost.push([f, m]));
    a.onMessage((_f, m) => atA.push(m));
    a.send('H', { t: 'input', seq: 1 }, 'reliable');
    host.broadcast({ t: 'snap', tick: 7 }, 'unreliable');
    await wait(15);
    expect(atHost).toEqual([['A', { t: 'input', seq: 1 }]]);
    expect(atA).toEqual([{ t: 'snap', tick: 7 }]);
    expect(host.stats().messagesOut).toBe(2);
    expect(a.stats().bytesIn).toBeGreaterThan(0);
    host.close(); a.close(); b.close();
  });

  it('unreliable messages may drop, reliable ones never do', async () => {
    FakePC.dropEvery = 3;
    try {
      const hub = new FakeHub();
      const host = new WebRtcTransport(new FakeSignaling('H', hub), [], PC);
      const a = new WebRtcTransport(new FakeSignaling('A', hub), [], PC);
      await host.connect();
      await a.connect();
      await wait(10);
      const got: { ch: string; i: number }[] = [];
      host.onMessage((_f, m) => got.push(m as { ch: string; i: number }));
      for (let i = 0; i < 30; i++) { a.send('H', { ch: 'r', i }, 'reliable'); a.send('H', { ch: 'u', i }, 'unreliable'); }
      await wait(20);
      expect(got.filter((m) => m.ch === 'r')).toHaveLength(30);
      expect(got.filter((m) => m.ch === 'u').length).toBeLessThan(30);
      host.close(); a.close();
    } finally { FakePC.dropEvery = 0; }
  });

  it('host sees a client leave, and a client is told when the host goes away', async () => {
    const hub = new FakeHub();
    const host = new WebRtcTransport(new FakeSignaling('H', hub), [], PC);
    const a = new WebRtcTransport(new FakeSignaling('A', hub), [], PC);
    const b = new WebRtcTransport(new FakeSignaling('B', hub), [], PC);
    await host.connect();
    await a.connect();
    await b.connect();
    await wait(10);
    const left: string[] = [];
    host.onPeerLeave((p) => left.push(p));
    a.close();
    await wait(10);
    expect(left).toEqual(['A']);
    let lost = false;
    b.onHostLost(() => { lost = true; });
    host.close();
    await wait(10);
    expect(lost).toBe(true);
    b.close();
  });
});
