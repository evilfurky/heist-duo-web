/**
 * WebRTC signaling (§4.1, P7). Signaling only brokers the room's host election and the
 * offer/answer/ICE exchange; game traffic then flows peer to peer over data channels.
 *
 * Implementations:
 * - BroadcastChannelSignaling: same-browser tabs, for local testing without any account.
 * - Supabase Realtime signaling: added when online multiplayer testing starts (needs credentials).
 */
import { Emitter, type PeerId } from './Transport';

export type SignalData =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'ice'; candidate: RTCIceCandidateInit };

export interface Signaling {
  readonly localId: PeerId;
  /** Joins the room and resolves with the host's id (which may be this peer). */
  join(): Promise<PeerId>;
  send(to: PeerId, data: SignalData): void;
  onSignal(cb: (from: PeerId, data: SignalData) => void): () => void;
  /** Host side: a new client asked to join. */
  onPeerHello(cb: (peer: PeerId) => void): () => void;
  close(): void;
}

interface Env { k: 'host?' | 'host!' | 'hello' | 'sig'; from: PeerId; to?: PeerId; data?: SignalData; started?: number }

const PROBE_MS = 350;

/** Signaling over a BroadcastChannel: only reaches tabs of the same browser. */
export class BroadcastChannelSignaling implements Signaling {
  readonly localId: PeerId;
  private readonly bc: BroadcastChannel;
  private host: PeerId | null = null;
  private started = 0;
  private readonly signals = new Emitter<[PeerId, SignalData]>();
  private readonly hellos = new Emitter<[PeerId]>();

  constructor(roomId: string, localId?: PeerId) {
    this.localId = localId ?? `rtc-${Math.random().toString(36).slice(2, 9)}`;
    this.bc = new BroadcastChannel(`heistduo.signal.${roomId}`);
    this.bc.onmessage = (e: MessageEvent<Env>) => this.handle(e.data);
  }

  async join(): Promise<PeerId> {
    this.post({ k: 'host?', from: this.localId });
    await new Promise((r) => setTimeout(r, PROBE_MS));
    if (!this.host) {
      this.host = this.localId;
      this.started = Date.now();
      this.post({ k: 'host!', from: this.localId, started: this.started });
    } else {
      this.post({ k: 'hello', from: this.localId, to: this.host });
    }
    return this.host;
  }

  send(to: PeerId, data: SignalData): void { this.post({ k: 'sig', from: this.localId, to, data }); }
  onSignal(cb: (from: PeerId, data: SignalData) => void): () => void { return this.signals.on(cb); }
  onPeerHello(cb: (peer: PeerId) => void): () => void { return this.hellos.on(cb); }
  close(): void { try { this.bc.close(); } catch { /* closed */ } }

  private post(e: Env): void { try { this.bc.postMessage(e); } catch { /* closed */ } }

  private handle(e: Env): void {
    if (e.from === this.localId || (e.to && e.to !== this.localId)) return;
    if (e.k === 'host?' && this.host === this.localId) this.post({ k: 'host!', from: this.localId, started: this.started });
    else if (e.k === 'host!' && !this.host) this.host = e.from;
    else if (e.k === 'hello' && this.host === this.localId) this.hellos.emit(e.from);
    else if (e.k === 'sig' && e.data) this.signals.emit(e.from, e.data);
  }
}
