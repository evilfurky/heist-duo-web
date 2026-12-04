import { Emitter, approxSize, type Channel, type PeerId, type Transport, type TransportStats } from './Transport';

interface Envelope { kind: 'hello' | 'host?' | 'host!' | 'msg' | 'bye' | 'beat'; from: PeerId; to?: PeerId; body?: unknown; hostStarted?: number }

const HOST_PROBE_MS = 350;
const HEARTBEAT_MS = 1000;
const PEER_TIMEOUT_MS = 4000;

/**
 * Two-tab local co-op (pre-Supabase multiplayer testing). Tabs in the same browser share a
 * BroadcastChannel per room. The first tab to claim the room becomes host; later tabs join as clients.
 */
export class BroadcastChannelTransport implements Transport {
  readonly localId: PeerId;
  private readonly bc: BroadcastChannel;
  private host: PeerId | null = null;
  private hostStarted = 0;
  private readonly lastSeen = new Map<PeerId, number>();
  private readonly messages = new Emitter<[PeerId, unknown]>();
  private readonly joins = new Emitter<[PeerId]>();
  private readonly leaves = new Emitter<[PeerId]>();
  private readonly hostLost = new Emitter<[]>();
  private readonly st: TransportStats = { bytesIn: 0, bytesOut: 0, messagesIn: 0, messagesOut: 0 };
  private beat: ReturnType<typeof setInterval> | null = null;

  constructor(readonly roomId: string, private readonly measure = true) {
    this.localId = `tab-${Math.random().toString(36).slice(2, 9)}`;
    this.bc = new BroadcastChannel(`heistduo.room.${roomId}`);
    this.bc.onmessage = (e: MessageEvent<Envelope>) => this.handle(e.data);
    if (typeof addEventListener === 'function') addEventListener('pagehide', () => this.close());
  }

  private connecting: Promise<void> | null = null;

  /** Safe to call more than once: later calls return the first connection attempt. */
  connect(): Promise<void> {
    return (this.connecting ??= this.doConnect());
  }

  private async doConnect(): Promise<void> {
    this.post({ kind: 'host?', from: this.localId });
    await new Promise((r) => setTimeout(r, HOST_PROBE_MS));
    if (!this.host) {
      this.host = this.localId;
      this.hostStarted = Date.now();
      this.post({ kind: 'host!', from: this.localId, hostStarted: this.hostStarted });
    } else {
      this.post({ kind: 'hello', from: this.localId, to: this.host });
    }
    this.beat = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
  }

  isHost(): boolean { return this.host === this.localId; }
  hostId(): PeerId | null { return this.host; }
  peers(): PeerId[] { return this.isHost() ? [...this.lastSeen.keys()] : this.host ? [this.host] : []; }

  send(to: PeerId, msg: unknown, _channel: Channel): void {
    this.st.messagesOut++;
    if (this.measure) this.st.bytesOut += approxSize(msg);
    this.post({ kind: 'msg', from: this.localId, to, body: msg });
  }

  broadcast(msg: unknown, channel: Channel): void {
    for (const p of this.peers()) this.send(p, msg, channel);
  }

  onMessage(cb: (from: PeerId, msg: unknown) => void): () => void { return this.messages.on(cb); }
  onPeerJoin(cb: (peer: PeerId) => void): () => void { return this.joins.on(cb); }
  onPeerLeave(cb: (peer: PeerId) => void): () => void { return this.leaves.on(cb); }
  onHostLost(cb: () => void): () => void { return this.hostLost.on(cb); }
  stats(): TransportStats { return { ...this.st }; }

  close(): void {
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
    try { this.post({ kind: 'bye', from: this.localId }); this.bc.close(); } catch { /* already closed */ }
  }

  private post(e: Envelope): void {
    try { this.bc.postMessage(e); } catch { /* closed */ }
  }

  private handle(e: Envelope): void {
    if (e.from === this.localId) return;
    if (e.to && e.to !== this.localId) return;
    switch (e.kind) {
      case 'host?':
        if (this.isHost()) this.post({ kind: 'host!', from: this.localId, hostStarted: this.hostStarted });
        break;
      case 'host!':
        if (!this.host) this.host = e.from;
        else if (this.isHost() && (e.hostStarted ?? 0) < this.hostStarted) {
          // Split-brain on simultaneous start: the older host wins.
          this.host = e.from;
        }
        break;
      case 'hello':
        if (this.isHost() && !this.lastSeen.has(e.from)) {
          this.lastSeen.set(e.from, Date.now());
          this.joins.emit(e.from);
        }
        break;
      case 'beat':
        if (this.isHost() && this.lastSeen.has(e.from)) this.lastSeen.set(e.from, Date.now());
        if (!this.isHost() && e.from === this.host) this.lastSeen.set(e.from, Date.now());
        break;
      case 'bye':
        this.dropPeer(e.from);
        break;
      case 'msg':
        this.st.messagesIn++;
        if (this.measure) this.st.bytesIn += approxSize(e.body);
        this.lastSeen.set(e.from, Date.now());
        this.messages.emit(e.from, e.body);
        break;
    }
  }

  private heartbeat(): void {
    this.post({ kind: 'beat', from: this.localId });
    const now = Date.now();
    for (const [peer, t] of this.lastSeen) if (now - t > PEER_TIMEOUT_MS) this.dropPeer(peer);
  }

  private dropPeer(peer: PeerId): void {
    if (this.isHost()) {
      if (this.lastSeen.delete(peer)) this.leaves.emit(peer);
    } else if (peer === this.host) {
      this.host = null;
      this.hostLost.emit();
    }
  }
}
