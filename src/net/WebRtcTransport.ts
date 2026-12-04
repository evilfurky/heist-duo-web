import { NET } from '../content/tuning';
import type { Signaling, SignalData } from './Signaling';
import { Emitter, type Channel, type PeerId, type Transport, type TransportStats } from './Transport';

/** The parts of the browser WebRTC API this transport uses (lets tests inject a fake). */
export type PeerConnectionCtor = new (config: RTCConfiguration) => RTCPeerConnection;

interface Link { pc: RTCPeerConnection; reliable: RTCDataChannel | null; unreliable: RTCDataChannel | null; open: boolean; pendingIce: RTCIceCandidateInit[] }

/**
 * Peer-to-peer transport over WebRTC data channels (P7). Star topology: the host keeps one
 * connection per client; clients only connect to the host. Each link has a reliable (ordered)
 * channel and an unreliable (unordered, no retransmits) channel for snapshots and inputs.
 * The host is chosen by the Signaling layer; there is no host migration in the MVP.
 */
export class WebRtcTransport implements Transport {
  readonly localId: PeerId;
  private host: PeerId | null = null;
  private readonly links = new Map<PeerId, Link>();
  private readonly messages = new Emitter<[PeerId, unknown]>();
  private readonly joins = new Emitter<[PeerId]>();
  private readonly leaves = new Emitter<[PeerId]>();
  private readonly hostLost = new Emitter<[]>();
  private readonly st: TransportStats = { bytesIn: 0, bytesOut: 0, messagesIn: 0, messagesOut: 0 };
  private readonly unsub: (() => void)[] = [];
  private closed = false;

  constructor(
    private readonly signaling: Signaling,
    private readonly iceServers: RTCIceServer[] = NET.iceServers.map((s) => ({ ...s })),
    private readonly PC: PeerConnectionCtor = globalThis.RTCPeerConnection,
  ) {
    this.localId = signaling.localId;
  }

  private connecting: Promise<void> | null = null;

  /** Safe to call more than once: later calls return the first connection attempt. */
  connect(): Promise<void> {
    return (this.connecting ??= this.doConnect());
  }

  private async doConnect(): Promise<void> {
    this.unsub.push(this.signaling.onSignal((from, data) => void this.onSignal(from, data)));
    this.unsub.push(this.signaling.onPeerHello((peer) => this.acceptPeer(peer)));
    this.host = await this.signaling.join();
    if (this.host === this.localId) return;
    // Client: open both channels towards the host and wait until they are ready.
    const link = this.makeLink(this.host);
    link.reliable = this.wire(this.host, link, link.pc.createDataChannel('reliable', { ordered: true }));
    link.unreliable = this.wire(this.host, link, link.pc.createDataChannel('unreliable', { ordered: false, maxRetransmits: 0 }));
    const offer = await link.pc.createOffer();
    await link.pc.setLocalDescription(offer);
    this.signaling.send(this.host, { type: 'offer', sdp: offer.sdp ?? '' });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not connect to the host (WebRTC timed out).')), NET.connectTimeoutMs);
      const check = setInterval(() => { if (link.open) { clearTimeout(timer); clearInterval(check); resolve(); } }, 20);
    });
  }

  isHost(): boolean { return this.host === this.localId; }
  hostId(): PeerId | null { return this.host; }
  peers(): PeerId[] { return [...this.links.entries()].filter(([, l]) => l.open).map(([p]) => p); }

  send(to: PeerId, msg: unknown, channel: Channel): void {
    const link = this.links.get(to);
    const ch = channel === 'unreliable' ? link?.unreliable ?? link?.reliable : link?.reliable;
    if (!ch || ch.readyState !== 'open') return;
    // Drop unreliable traffic when the buffer backs up instead of building latency.
    if (channel === 'unreliable' && ch.bufferedAmount > NET.maxUnreliableBuffer) return;
    const text = JSON.stringify(msg);
    try { ch.send(text); } catch { return; }
    this.st.messagesOut++;
    this.st.bytesOut += text.length;
  }

  broadcast(msg: unknown, channel: Channel): void { for (const p of this.peers()) this.send(p, msg, channel); }
  onMessage(cb: (from: PeerId, msg: unknown) => void): () => void { return this.messages.on(cb); }
  onPeerJoin(cb: (peer: PeerId) => void): () => void { return this.joins.on(cb); }
  onPeerLeave(cb: (peer: PeerId) => void): () => void { return this.leaves.on(cb); }
  onHostLost(cb: () => void): () => void { return this.hostLost.on(cb); }
  stats(): TransportStats { return { ...this.st }; }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsub.forEach((u) => u());
    for (const l of this.links.values()) { try { l.pc.close(); } catch { /* closed */ } }
    this.links.clear();
    this.signaling.close();
  }

  // ------------------------------------------------------------------ internals

  private makeLink(peer: PeerId): Link {
    const pc = new this.PC({ iceServers: this.iceServers });
    const link: Link = { pc, reliable: null, unreliable: null, open: false, pendingIce: [] };
    this.links.set(peer, link);
    pc.onicecandidate = (e) => { if (e.candidate) this.signaling.send(peer, { type: 'ice', candidate: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(peer);
    };
    pc.ondatachannel = (e) => {
      if (e.channel.label === 'unreliable') link.unreliable = this.wire(peer, link, e.channel);
      else link.reliable = this.wire(peer, link, e.channel);
    };
    return link;
  }

  private wire(peer: PeerId, link: Link, ch: RTCDataChannel): RTCDataChannel {
    ch.onopen = () => this.maybeOpen(peer, link);
    ch.onclose = () => this.drop(peer);
    ch.onmessage = (e: MessageEvent) => {
      if (typeof e.data !== 'string') return;
      this.st.messagesIn++;
      this.st.bytesIn += e.data.length;
      let msg: unknown;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.messages.emit(peer, msg);
    };
    if (ch.readyState === 'open') queueMicrotask(() => this.maybeOpen(peer, link));
    return ch;
  }

  private maybeOpen(peer: PeerId, link: Link): void {
    if (link.open || link.reliable?.readyState !== 'open' || link.unreliable?.readyState !== 'open') return;
    link.open = true;
    if (this.isHost()) this.joins.emit(peer);
  }

  /** Host: a client said hello; it will send an offer next. Nothing to do until then. */
  private acceptPeer(_peer: PeerId): void { /* the offer creates the link */ }

  private async onSignal(from: PeerId, data: SignalData): Promise<void> {
    if (this.closed) return;
    if (data.type === 'offer') {
      if (!this.isHost()) return;
      this.links.get(from)?.pc.close();
      const link = this.makeLink(from);
      await link.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      for (const c of link.pendingIce.splice(0)) await link.pc.addIceCandidate(c).catch(() => undefined);
      const answer = await link.pc.createAnswer();
      await link.pc.setLocalDescription(answer);
      this.signaling.send(from, { type: 'answer', sdp: answer.sdp ?? '' });
    } else if (data.type === 'answer') {
      const link = this.links.get(from);
      if (!link) return;
      await link.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
      for (const c of link.pendingIce.splice(0)) await link.pc.addIceCandidate(c).catch(() => undefined);
    } else {
      const link = this.links.get(from);
      if (!link) return;
      if (!link.pc.remoteDescription) link.pendingIce.push(data.candidate);
      else await link.pc.addIceCandidate(data.candidate).catch(() => undefined);
    }
  }

  private drop(peer: PeerId): void {
    const link = this.links.get(peer);
    if (!link) return;
    this.links.delete(peer);
    try { link.pc.close(); } catch { /* closed */ }
    if (this.isHost()) { if (link.open) this.leaves.emit(peer); } else if (peer === this.host && !this.closed) this.hostLost.emit();
  }
}
