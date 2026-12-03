/**
 * Network transport abstraction (§4.1). Every gameplay action goes through a Transport, even in
 * single-player (LoopbackTransport), so multiplayer is never a retrofit.
 * Implementations: LoopbackTransport, BroadcastChannelTransport (two tabs), WebRtcTransport (P2P).
 */
export type PeerId = string;
export type Channel = 'reliable' | 'unreliable';

export interface TransportStats { bytesIn: number; bytesOut: number; messagesIn: number; messagesOut: number }

export interface Transport {
  readonly localId: PeerId;
  /** Resolves once the transport knows whether it is the host. */
  connect(): Promise<void>;
  isHost(): boolean;
  hostId(): PeerId | null;
  peers(): PeerId[];
  send(to: PeerId, msg: unknown, channel: Channel): void;
  broadcast(msg: unknown, channel: Channel): void;
  onMessage(cb: (from: PeerId, msg: unknown) => void): () => void;
  onPeerJoin(cb: (peer: PeerId) => void): () => void;
  onPeerLeave(cb: (peer: PeerId) => void): () => void;
  /** Fired on clients when the host disappears (MVP: no host migration). */
  onHostLost(cb: () => void): () => void;
  stats(): TransportStats;
  close(): void;
}

/** Small typed event helper used by transports. */
export class Emitter<T extends unknown[]> {
  private readonly subs = new Set<(...args: T) => void>();
  on(cb: (...args: T) => void): () => void { this.subs.add(cb); return () => this.subs.delete(cb); }
  emit(...args: T): void { this.subs.forEach((cb) => cb(...args)); }
}

export function approxSize(msg: unknown): number {
  try { return JSON.stringify(msg).length; } catch { return 0; }
}
