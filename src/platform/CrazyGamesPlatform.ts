import { FEATURE_FLAGS, type AdPlacement } from '../content/adPlacements';
import { LocalDevPlatform } from './LocalDevPlatform';
import type { Platform, PlatformSettings, PlatformUser, PurchaseResult, RoomInfo, SystemInfo } from './Platform';

/* Minimal typing of the CrazyGames HTML5 SDK v3 surface we use. Verified against docs in P10. */
interface CgUser { userId: string; username: string; profilePictureUrl?: string }
interface CgSdk {
  init(): Promise<void>;
  environment: 'local' | 'crazygames' | 'disabled';
  game: {
    gameplayStart(): void; gameplayStop(): void; loadingStart(): void; loadingStop(): void;
    inviteLink(params: Record<string, string>): string; getInviteParam(key: string): string | null;
    updateRoom?(info: RoomInfo): void; isInstantMultiplayer?: boolean;
    settings: { muteAudio: boolean; disableChat: boolean };
    addSettingsChangeListener(cb: (s: { muteAudio: boolean; disableChat: boolean }) => void): void;
    removeSettingsChangeListener?(cb: (s: { muteAudio: boolean; disableChat: boolean }) => void): void;
  };
  user: {
    getUser(): Promise<CgUser | null>; getUserToken(): Promise<string>;
    addAuthListener(cb: (u: CgUser | null) => void): void; removeAuthListener?(cb: (u: CgUser | null) => void): void;
    systemInfo: { device: { type: 'desktop' | 'tablet' | 'mobile' }; browser: { name: string }; os: { name: string } };
    isUserAccountAvailable: boolean;
  };
  data: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  ad: { requestAd(type: 'midgame' | 'rewarded', cb: { adStarted?(): void; adFinished?(): void; adError?(e: unknown): void }): void };
}

function sdk(): CgSdk | null {
  return (window as unknown as { CrazyGames?: { SDK?: CgSdk } }).CrazyGames?.SDK ?? null;
}

/**
 * CrazyGames platform (P10). All SDK calls live here (§4.1). Falls back to LocalDevPlatform
 * behaviour when the SDK is unavailable, so the build never breaks outside CrazyGames.
 */
export class CrazyGamesPlatform implements Platform {
  readonly name = 'crazygames';
  readonly adsEnabled = FEATURE_FLAGS.adsEnabled;
  private readonly fallback = new LocalDevPlatform();
  private s: CgSdk | null = null;
  private user: PlatformUser | null = null;
  private inGameplay = false;

  async init(): Promise<void> {
    this.s = sdk();
    if (this.s) {
      try { await this.s.init(); } catch (e) { console.warn('[crazygames] init failed', e); this.s = null; }
    }
    await this.fallback.init();
    await this.refreshUser();
  }

  private async refreshUser(): Promise<void> {
    const s = this.s;
    if (!s || !s.user.isUserAccountAvailable) { this.user = await this.fallback.getUser(); return; }
    const u = await s.user.getUser().catch(() => null);
    if (u) {
      const token = await s.user.getUserToken().catch(() => undefined);
      this.user = { id: u.userId, username: u.username, avatarUrl: u.profilePictureUrl, isGuest: false, token };
    } else {
      this.user = await this.fallback.getUser();
    }
  }

  loadingStart(): void { this.s?.game.loadingStart(); }
  loadingStop(): void { this.s?.game.loadingStop(); }
  gameplayStart(): void { if (!this.inGameplay) { this.inGameplay = true; this.s?.game.gameplayStart(); } }
  gameplayStop(): void { if (this.inGameplay) { this.inGameplay = false; this.s?.game.gameplayStop(); } }

  async getUser(): Promise<PlatformUser | null> { return this.user; }

  onAuthChange(cb: (user: PlatformUser | null) => void): () => void {
    const s = this.s;
    if (!s) return () => undefined;
    const h = () => { void this.refreshUser().then(() => cb(this.user)); };
    s.user.addAuthListener(h);
    return () => s.user.removeAuthListener?.(h);
  }

  async save(key: string, value: string): Promise<void> {
    if (this.s) this.s.data.setItem(key, value);
    else await this.fallback.save(key, value);
  }

  async load(key: string): Promise<string | null> {
    return this.s ? this.s.data.getItem(key) : this.fallback.load(key);
  }

  showRewarded(placement: AdPlacement): Promise<boolean> {
    const s = this.s;
    if (!this.adsEnabled || !s) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.gameplayStop();
      s.ad.requestAd('rewarded', {
        adFinished: () => { this.gameplayStart(); resolve(true); },
        adError: (e) => { console.warn('[ads] rewarded error', placement, e); this.gameplayStart(); resolve(false); },
      });
    });
  }

  showMidgame(placement: AdPlacement): Promise<void> {
    const s = this.s;
    if (!this.adsEnabled || !s) return Promise.resolve();
    return new Promise((resolve) => {
      this.gameplayStop();
      const done = () => { this.gameplayStart(); resolve(); };
      s.ad.requestAd('midgame', { adFinished: done, adError: (e) => { console.warn('[ads] midgame error', placement, e); done(); } });
    });
  }

  inviteLink(params: Record<string, string>): string { return this.s ? this.s.game.inviteLink(params) : this.fallback.inviteLink(params); }
  getInviteParam(key: string): string | null { return this.s ? this.s.game.getInviteParam(key) : this.fallback.getInviteParam(key); }
  updateRoom(info: RoomInfo): void { this.s?.game.updateRoom?.(info); }
  isInstantMultiplayer(): boolean { return this.s?.game.isInstantMultiplayer ?? this.fallback.isInstantMultiplayer(); }

  getSettings(): PlatformSettings {
    const st = this.s?.game.settings;
    return st ? { muteAudio: st.muteAudio, disableChat: st.disableChat } : this.fallback.getSettings();
  }

  onSettingsChange(cb: (s: PlatformSettings) => void): () => void {
    const s = this.s;
    if (!s) return this.fallback.onSettingsChange(cb);
    const h = (x: { muteAudio: boolean; disableChat: boolean }) => cb({ muteAudio: x.muteAudio, disableChat: x.disableChat });
    s.game.addSettingsChangeListener(h);
    return () => s.game.removeSettingsChangeListener?.(h);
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
