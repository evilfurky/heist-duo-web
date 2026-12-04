import { FEATURE_FLAGS, type AdPlacement } from '../content/adPlacements';
import { LocalDevPlatform } from './LocalDevPlatform';
import type { Platform, PlatformSettings, PlatformUser, PurchaseResult, RoomInfo, SystemInfo } from './Platform';

/** SDK v3 script (docs.crazygames.com/sdk/html5-v3/intro). Loaded only by CrazyGames builds. */
export const CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

/*
 * Typing of the CrazyGames HTML5 SDK v3 surface we use, checked against the docs on 2026-12-04.
 * Members the docs page did not show in full (listener add/remove names, settings) are optional
 * and every call is guarded, so a renamed member degrades to the local behaviour instead of crashing.
 */
interface CgUser { username: string; profilePictureUrl?: string }
type CgSettings = { muteAudio: boolean; disableChat: boolean };
interface CgSdk {
  init(): Promise<void>;
  environment: 'local' | 'crazygames' | 'disabled';
  game: {
    gameplayStart(): void; gameplayStop(): void; loadingStart(): void; loadingStop(): void; happytime?(): void;
    inviteLink(params: Record<string, string>): string;
    getInviteParam?(key: string): string | null;
    inviteParams?: Record<string, string> | null;
    updateRoom?(info: Partial<RoomInfo>): void; leftRoom?(): void;
    addJoinRoomListener?(cb: (params: Record<string, string>) => void): void;
    removeJoinRoomListener?(cb: (params: Record<string, string>) => void): void;
    isInstantMultiplayer?: boolean;
    settings?: CgSettings;
    addSettingsChangeListener?(cb: (s: CgSettings) => void): void;
    removeSettingsChangeListener?(cb: (s: CgSettings) => void): void;
  };
  user: {
    getUser(): Promise<CgUser | null>; getUserToken(): Promise<string>;
    addAuthListener?(cb: (u: CgUser | null) => void): void; removeAuthListener?(cb: (u: CgUser | null) => void): void;
    systemInfo: { device: { type: 'desktop' | 'tablet' | 'mobile' }; browser: { name: string }; os: { name: string } };
    isUserAccountAvailable: boolean;
  };
  data: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  ad: { requestAd(type: 'midgame' | 'rewarded', cb: { adStarted?(): void; adFinished?(): void; adError?(e: unknown): void }): void };
}

function sdk(): CgSdk | null {
  return (window as unknown as { CrazyGames?: { SDK?: CgSdk } }).CrazyGames?.SDK ?? null;
}

function loadScript(src: string, timeoutMs: number): Promise<void> {
  if (sdk()) return Promise.resolve();
  return new Promise((resolve) => {
    const el = document.createElement('script');
    const timer = setTimeout(resolve, timeoutMs);
    el.src = src;
    el.onload = el.onerror = () => { clearTimeout(timer); resolve(); };
    document.head.appendChild(el);
  });
}

/** Reads the user id from the SDK token. Only a display hint: the backend verifies the token itself. */
function tokenUserId(token: string): string | null {
  try {
    const part = token.split('.')[1] ?? '';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { userId?: unknown };
    return typeof json.userId === 'string' ? json.userId : null;
  } catch { return null; }
}

/**
 * CrazyGames platform (P10). All SDK calls live here (§4.1). Falls back to LocalDevPlatform
 * behaviour when the SDK is missing or its environment is `disabled`, so the build never breaks
 * outside CrazyGames.
 */
export class CrazyGamesPlatform implements Platform {
  readonly name = 'crazygames';
  readonly adsEnabled = FEATURE_FLAGS.adsEnabled;
  private readonly fallback = new LocalDevPlatform();
  private s: CgSdk | null = null;
  private user: PlatformUser | null = null;
  private inGameplay = false;

  async init(): Promise<void> {
    await loadScript(CRAZYGAMES_SDK_URL, 8000);
    this.s = sdk();
    if (this.s) {
      try { await this.s.init(); } catch (e) { console.warn('[crazygames] init failed', e); this.s = null; }
      // On other domains every SDK call throws ("disabled"), so behave like a local build.
      if (this.s?.environment === 'disabled') this.s = null;
    }
    await this.fallback.init();
    await this.refreshUser();
  }

  private async refreshUser(): Promise<void> {
    const s = this.s;
    if (!s || !s.user.isUserAccountAvailable) { this.user = await this.fallback.getUser(); return; }
    const u = await s.user.getUser().catch(() => null);
    const token = u ? await s.user.getUserToken().catch(() => undefined) : undefined;
    const id = token ? tokenUserId(token) : null;
    // getUser() has no id field in v3; the id comes from the token, which the backend verifies.
    const guest = await this.fallback.getUser();
    this.user = u && id ? { id, username: u.username, avatarUrl: u.profilePictureUrl, isGuest: false, token, guestId: guest?.id } : guest;
  }

  private safe(fn: () => void): void { try { fn(); } catch (e) { console.warn('[crazygames]', e); } }

  loadingStart(): void { this.safe(() => this.s?.game.loadingStart()); }
  loadingStop(): void { this.safe(() => this.s?.game.loadingStop()); }
  gameplayStart(): void { if (!this.inGameplay) { this.inGameplay = true; this.safe(() => this.s?.game.gameplayStart()); } }
  gameplayStop(): void { if (this.inGameplay) { this.inGameplay = false; this.safe(() => this.s?.game.gameplayStop()); } }
  happytime(): void { this.safe(() => this.s?.game.happytime?.()); }

  async getUser(): Promise<PlatformUser | null> { return this.user; }

  onAuthChange(cb: (user: PlatformUser | null) => void): () => void {
    const s = this.s;
    if (!s?.user.addAuthListener) return () => undefined;
    const h = () => { void this.refreshUser().then(() => cb(this.user)); };
    s.user.addAuthListener(h);
    return () => s.user.removeAuthListener?.(h);
  }

  async save(key: string, value: string): Promise<void> {
    if (this.s) this.safe(() => this.s!.data.setItem(key, value));
    else await this.fallback.save(key, value);
  }

  async load(key: string): Promise<string | null> {
    if (!this.s) return this.fallback.load(key);
    try { return this.s.data.getItem(key); } catch { return null; }
  }

  showRewarded(placement: AdPlacement): Promise<boolean> {
    const s = this.s;
    if (!this.adsEnabled || !s) return Promise.resolve(false);
    return new Promise((resolve) => {
      const wasPlaying = this.inGameplay;
      this.gameplayStop();
      const end = (ok: boolean) => { if (wasPlaying) this.gameplayStart(); resolve(ok); };
      try {
        s.ad.requestAd('rewarded', { adFinished: () => end(true), adError: (e) => { console.warn('[ads] rewarded error', placement, e); end(false); } });
      } catch { end(false); }
    });
  }

  showMidgame(placement: AdPlacement): Promise<void> {
    const s = this.s;
    if (!this.adsEnabled || !s) return Promise.resolve();
    return new Promise((resolve) => {
      const wasPlaying = this.inGameplay;
      this.gameplayStop();
      const done = () => { if (wasPlaying) this.gameplayStart(); resolve(); };
      try {
        s.ad.requestAd('midgame', { adFinished: done, adError: (e) => { console.warn('[ads] midgame error', placement, e); done(); } });
      } catch { done(); }
    });
  }

  inviteLink(params: Record<string, string>): string {
    if (!this.s) return this.fallback.inviteLink(params);
    try { return this.s.game.inviteLink(params); } catch { return this.fallback.inviteLink(params); }
  }

  getInviteParam(key: string): string | null {
    const g = this.s?.game;
    if (!g) return this.fallback.getInviteParam(key);
    try { return g.getInviteParam?.(key) ?? g.inviteParams?.[key] ?? this.fallback.getInviteParam(key); } catch { return this.fallback.getInviteParam(key); }
  }

  updateRoom(info: Partial<RoomInfo>): void { this.safe(() => this.s?.game.updateRoom?.(info)); }
  leftRoom(): void { this.safe(() => this.s?.game.leftRoom?.()); }

  onJoinRoom(cb: (params: Record<string, string>) => void): () => void {
    const g = this.s?.game;
    if (!g?.addJoinRoomListener) return () => undefined;
    g.addJoinRoomListener(cb);
    return () => g.removeJoinRoomListener?.(cb);
  }

  isInstantMultiplayer(): boolean { return this.s?.game.isInstantMultiplayer ?? this.fallback.isInstantMultiplayer(); }

  getSettings(): PlatformSettings {
    const st = this.s?.game.settings;
    return st ? { muteAudio: !!st.muteAudio, disableChat: !!st.disableChat } : this.fallback.getSettings();
  }

  onSettingsChange(cb: (s: PlatformSettings) => void): () => void {
    const g = this.s?.game;
    if (!g?.addSettingsChangeListener) return this.fallback.onSettingsChange(cb);
    const h = (x: CgSettings) => cb({ muteAudio: !!x.muteAudio, disableChat: !!x.disableChat });
    g.addSettingsChangeListener(h);
    return () => g.removeSettingsChangeListener?.(h);
  }

  systemInfo(): SystemInfo {
    const si = this.s?.user.systemInfo;
    if (!si) return this.fallback.systemInfo();
    return { device: si.device.type, browser: si.browser.name, os: si.os.name };
  }

  async purchase(_sku: string): Promise<PurchaseResult> {
    // IAP (Xsolla) is invite-only and signed-in only (§2). Interface stub.
    return { ok: false, reason: 'disabled' };
  }
}
