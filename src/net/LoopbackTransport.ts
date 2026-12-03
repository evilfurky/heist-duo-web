import { Emitter, approxSize, type Channel, type PeerId, type Transport, type TransportStats } from './Transport';

/**
 * In-memory transport pair for single-player: the host and the local client live in the same tab
 * but still talk through messages. Delivery is deferred to a microtask to mimic async networks.
 */
export class LoopbackTransport implements Transport {
  private other: LoopbackTransport | null = null;
  private readonly messages = new Emitter<[PeerId, unknown]>();
  private readonly joins = new Emitter<[PeerId]>();
  private readonly leaves = new Emitter<[PeerId]>();
  private readonly hostLost = new Emitter<[]>();
  private readonly st: TransportStats = { bytesIn: 0, bytesOut: 0, messagesIn: 0, messagesOut: 0 };
  private closed = false;

  private constructor(readonly localId: PeerId, private readonly host: boolean, private readonly measure: boolean) {}

  /** Creates a connected [host, client] pair. */
  static pair(measure = false): [LoopbackTransport, LoopbackTransport] {
    const h = new LoopbackTransport('host', true, measure);
    const c = new LoopbackTransport('local', false, measure);
    h.other = c; c.other = h;
    return [h, c];
  }

  async connect(): Promise<void> {
    if (this.host && this.other) queueMicrotask(() => this.joins.emit(this.other?.localId ?? 'local'));
  }

  isHost(): boolean { return this.host; }
  hostId(): PeerId | null { return this.host ? this.localId : this.other?.localId ?? null; }
  peers(): PeerId[] { return this.other ? [this.other.localId] : []; }

  send(to: PeerId, msg: unknown, _channel: Channel): void {
    const o = this.other;
    if (!o || this.closed || to !== o.localId) return;
    this.st.messagesOut++;
    if (this.measure) { const n = approxSize(msg); this.st.bytesOut += n; o.st.bytesIn += n; }
    o.st.messagesIn++;
    const from = this.localId;
    queueMicrotask(() => { if (!o.closed) o.messages.emit(from, msg); });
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
    this.closed = true;
    const o = this.other;
    if (o && !o.closed) { if (this.host) o.hostLost.emit(); else o.leaves.emit(this.localId); }
  }
}
