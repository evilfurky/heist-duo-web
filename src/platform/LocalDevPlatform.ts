import { FEATURE_FLAGS, type AdPlacement } from '../content/adPlacements';
import type { Platform, PlatformSettings, PlatformUser, PurchaseResult, RoomInfo, SystemInfo } from './Platform';

const KEY_PREFIX = 'heistduo.';

/** Platform for local dev and GitHub Pages test builds: localStorage saves, a guest user, no ads. */
export class LocalDevPlatform implements Platform {
  readonly name = 'local';
  readonly adsEnabled = FEATURE_FLAGS.adsEnabled;
  private settings: PlatformSettings;
  private readonly settingsListeners = new Set<(s: PlatformSettings) => void>();
  private readonly params: URLSearchParams;
  private user: PlatformUser | null = null;

  constructor(search: string = typeof location !== 'undefined' ? location.search : '') {
    this.params = new URLSearchParams(search);
    this.settings = { muteAudio: this.params.get('muteAudio') === 'true', disableChat: this.params.get('disableChat') === 'true' };
  }

  async init(): Promise<void> {
    let id = await this.load('guestId');
    if (!id) {
      id = `guest-${Math.random().toString(36).slice(2, 10)}`;
      await this.save('guestId', id);
    }
    const tabName = this.params.get('name');
    const savedName = await this.load('displayName');
    this.user = { id: this.params.get('profile') ? `${id}-${this.params.get('profile')}` : id, username: tabName ?? savedName ?? `Guest${id.slice(-4).toUpperCase()}`, isGuest: true };
  }

  loadingStart(): void { /* no-op locally */ }
  loadingStop(): void { /* no-op locally */ }
  gameplayStart(): void { /* no-op locally */ }
  gameplayStop(): void { /* no-op locally */ }

  async getUser(): Promise<PlatformUser | null> { return this.user; }
  onAuthChange(_cb: (user: PlatformUser | null) => void): () => void { return () => undefined; }

  async save(key: string, value: string): Promise<void> {
    try { localStorage.setItem(KEY_PREFIX + this.profileKey(key), value); } catch { /* storage unavailable */ }
  }

  async load(key: string): Promise<string | null> {
    try { return localStorage.getItem(KEY_PREFIX + this.profileKey(key)); } catch { return null; }
  }

  async showRewarded(_placement: AdPlacement): Promise<boolean> { return false; }
  async showMidgame(_placement: AdPlacement): Promise<void> { /* ads off */ }

  inviteLink(params: Record<string, string>): string {
    const url = new URL(location.href);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return url.toString();
  }

  getInviteParam(key: string): string | null { return this.params.get(key); }
  updateRoom(_info: Partial<RoomInfo>): void { /* local only */ }
  leftRoom(): void { /* local only */ }
  onJoinRoom(_cb: (params: Record<string, string>) => void): () => void { return () => undefined; }
  happytime(): void { /* local only */ }
  isInstantMultiplayer(): boolean { return this.params.get('instantMultiplayer') === 'true'; }
  getSettings(): PlatformSettings { return { ...this.settings }; }

  onSettingsChange(cb: (s: PlatformSettings) => void): () => void {
    this.settingsListeners.add(cb);
    return () => this.settingsListeners.delete(cb);
  }

  /** Local-only helper so the settings menu can test the mute/chat listeners. */
  setSettings(s: Partial<PlatformSettings>): void {
    this.settings = { ...this.settings, ...s };
    this.settingsListeners.forEach((cb) => cb(this.getSettings()));
  }

  systemInfo(): SystemInfo {
    const forced = this.params.get('device');
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const device = forced === 'mobile' || forced === 'desktop' || forced === 'tablet' ? forced : mobile ? 'mobile' : 'desktop';
    return { device, browser: ua.includes('Firefox') ? 'firefox' : ua.includes('Safari') && !ua.includes('Chrome') ? 'safari' : 'chrome', os: /Android/i.test(ua) ? 'android' : /iPhone|iPad/i.test(ua) ? 'ios' : 'desktop' };
  }

  async purchase(_sku: string): Promise<PurchaseResult> { return { ok: false, reason: 'disabled' }; }

  /** Each `?profile=` gets its own save slot so two tabs act as two players. */
  private profileKey(key: string): string {
    const p = this.params.get('profile');
    return p && key !== 'guestId' ? `${p}.${key}` : key;
  }
}
