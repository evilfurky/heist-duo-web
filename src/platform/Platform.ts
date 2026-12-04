import type { AdPlacement } from '../content/adPlacements';

/** Single place for every platform call (§4.1). Implementations: LocalDevPlatform, CrazyGamesPlatform. */
export interface PlatformUser {
  id: string;
  username: string;
  avatarUrl?: string;
  isGuest: boolean;
  /** Platform token the backend verifies (CrazyGames user token). */
  token?: string;
  /** Local guest id, so guest progress can merge into the platform account on first login. */
  guestId?: string;
}

export interface PlatformSettings {
  muteAudio: boolean;
  disableChat: boolean;
}

export type DeviceType = 'desktop' | 'tablet' | 'mobile';

export interface SystemInfo {
  device: DeviceType;
  browser: string;
  os: string;
}

export interface RoomInfo {
  roomId: string;
  isJoinable: boolean;
  inviteParams: Record<string, string>;
}

export type PurchaseResult = { ok: false; reason: 'disabled' | 'cancelled' | 'error' } | { ok: true; orderId: string };

export interface Platform {
  readonly name: string;
  readonly adsEnabled: boolean;
  init(): Promise<void>;
  loadingStart(): void;
  loadingStop(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  getUser(): Promise<PlatformUser | null>;
  onAuthChange(cb: (user: PlatformUser | null) => void): () => void;
  /** Small key-value save (guest id, local settings). Game progress lives in the Backend. */
  save(key: string, value: string): Promise<void>;
  load(key: string): Promise<string | null>;
  /** Resolves true when the reward should be granted. */
  showRewarded(placement: AdPlacement): Promise<boolean>;
  showMidgame(placement: AdPlacement): Promise<void>;
  inviteLink(params: Record<string, string>): string;
  getInviteParam(key: string): string | null;
  /** Tells the platform which room the player is in, so friends can join (CrazyGames Update Room). */
  updateRoom(info: Partial<RoomInfo>): void;
  leftRoom(): void;
  /** Invite params when a friend accepts an invite while the game is already running. */
  onJoinRoom(cb: (params: Record<string, string>) => void): () => void;
  /** Short celebration for big moments only (e.g. a shop level-up). */
  happytime(): void;
  isInstantMultiplayer(): boolean;
  getSettings(): PlatformSettings;
  onSettingsChange(cb: (s: PlatformSettings) => void): () => void;
  systemInfo(): SystemInfo;
  purchase(sku: string): Promise<PurchaseResult>;
}
