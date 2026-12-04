import { DEFAULT_BINDINGS } from '../input/actions';
import { render, h } from 'preact';
import { ROOM_RULES } from '../content/bots';
import { AudioEngine } from '../audio/AudioEngine';
import type { Backend, RobberyRecord } from '../backend/Backend';
import { LocalMockBackend, LocalStorageStore } from '../backend/LocalMockBackend';
import { InputManager } from '../input/InputManager';
import { BroadcastChannelTransport } from '../net/BroadcastChannelTransport';
import { BroadcastChannelSignaling } from '../net/Signaling';
import { WebRtcTransport } from '../net/WebRtcTransport';
import { GameClient } from '../net/GameClient';
import { GameHost } from '../net/GameHost';
import { LoopbackTransport } from '../net/LoopbackTransport';
import type { Transport } from '../net/Transport';
import { CrazyGamesPlatform } from '../platform/CrazyGamesPlatform';
import { LocalDevPlatform } from '../platform/LocalDevPlatform';
import type { Platform } from '../platform/Platform';
import { Renderer } from '../render/Renderer';
import { initialTier, type QualityTier } from '../render/quality';
import type { PlayerProfile, SimEvent } from '../sim/types';
import { defaultWorld } from '../sim/world';
import { Hud, type UiActions } from '../ui/Hud';
import { UiStore, type SettingsState } from '../ui/store';
import '../ui/styles.css';
import { Game } from './Game';

const params = new URLSearchParams(location.search);
const money = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;

const DEFAULT_SETTINGS: SettingsState = { sfxVolume: 0.8, musicVolume: 0.5, sensitivity: 1, invertY: false, quality: 'auto', resolutionScale: 1, shake: 1, showFps: params.has('debug') };

function pickPlatform(): Platform {
  // `npm run build:crazygames` sets VITE_PLATFORM; `?platform=crazygames` tries the SDK in a test build.
  // GitHub Pages test builds use LocalDevPlatform.
  if (import.meta.env.VITE_PLATFORM === 'crazygames' || params.get('platform') === 'crazygames') return new CrazyGamesPlatform();
  return new LocalDevPlatform();
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const platform = pickPlatform();
  const store = new UiStore({
    snap: null, myId: -1, menu: 'none', toasts: [], popup: null, prompt: null, objective: null, tutorial: null, showTouch: false, pointerLocked: false,
    fps: 60, netInfo: '', roomLabel: '', settings: DEFAULT_SETTINGS, cameraYaw: 0, crosshairHit: 0, crosshairGap: 6, killFeed: [], hurtMarks: [], hurtAt: 0, ended: null, loading: 'Loading the city…', coopLink: '', isHost: true, padId: null,
  });
  const audio = new AudioEngine();
  let actions: UiActions | null = null;
  const mount = () => render(h(Hud, { store, actions: actions ?? noopActions }), uiRoot);
  mount();

  // The SDK must finish init() before any other call, loadingStart included.
  await platform.init();
  platform.loadingStart();
  const user = await platform.getUser();
  const sys = platform.systemInfo();
  const saved = await platform.load('settings');
  const settings: SettingsState = { ...DEFAULT_SETTINGS, ...(saved ? (JSON.parse(saved) as Partial<SettingsState>) : {}) };
  const showTouch = sys.device !== 'desktop';
  store.set({ settings, showTouch });

  const backend: Backend = new LocalMockBackend(new LocalStorageStore());
  const guestId = user?.guestId ?? user?.id ?? 'guest-local';
  const signIn = await backend.signIn({ platformUserId: user && !user.isGuest ? user.id : null, platformToken: user?.token, guestId, displayName: user?.username ?? 'Player' });
  backend.logEvent(signIn.accountId, 'session_start', { device: sys.device, isNew: signIn.isNew });

  // ---------------------------------------------------------------- room / transport
  // A friend's invite (CrazyGames invite link or room join) or a local `?coop=` link. Instant
  // multiplayer starts the player straight into a new private room they host.
  let coopRoom = platform.getInviteParam('coop');
  if (!coopRoom && platform.isInstantMultiplayer()) coopRoom = Math.random().toString(36).slice(2, 8);
  let host: GameHost | null = null;
  let clientTransport: Transport;
  const hostTransports: Transport[] = [];
  let roomLabel = 'Solo room · bots fill empty duos';
  // ?net=webrtc runs the same two-tab co-op over real WebRTC data channels (P7) instead of
  // BroadcastChannel; signaling still goes through a BroadcastChannel until the online backend exists.
  const useRtc = params.get('net') === 'webrtc';
  if (coopRoom) {
    const bc: Transport = useRtc ? new WebRtcTransport(new BroadcastChannelSignaling(coopRoom)) : new BroadcastChannelTransport(coopRoom);
    await bc.connect();
    if (bc.isHost()) {
      const [lh, lc] = LoopbackTransport.pair();
      hostTransports.push(lh, bc);
      clientTransport = lc;
      roomLabel = `Co-op room ${coopRoom}${useRtc ? ' (WebRTC)' : ''} · you are the host`;
    } else {
      clientTransport = bc;
      roomLabel = `Co-op room ${coopRoom}${useRtc ? ' (WebRTC)' : ''} · joined`;
    }
  } else {
    const [lh, lc] = LoopbackTransport.pair();
    hostTransports.push(lh);
    clientTransport = lc;
  }

  if (hostTransports.length) {
    const offlineShops = await backend.fetchOfflineShops({ level: signIn.profile.shopLevel, excludeAccountIds: [signIn.accountId], robberAccountId: signIn.accountId, count: ROOM_RULES.extraShopLots });
    host = new GameHost(hostTransports, {
      saveProfile: (p) => { void backend.saveProgress(p).then((r) => { if (!r.ok) console.warn('[backend] save rejected:', r.reason); }); },
      onEvents: (events, sim) => handleHostEvents(events, sim, backend),
    }, { roomId: coopRoom ?? 'solo', offlineShops });
    for (const t of hostTransports) await t.connect();
    addEventListener('pagehide', () => host?.close('The host closed the game.'));
  } else {
    await clientTransport.connect();
  }

  const preferDuo = coopRoom ? 0 : undefined;
  const profile: PlayerProfile | null = signIn.profile;
  const client = new GameClient(clientTransport, { accountId: signIn.accountId, name: user?.username ?? 'Player', profile, preferDuo });
  if (!coopRoom) client.interpDelay = 1 / 30;
  client.start();

  // ---------------------------------------------------------------- renderer / input / loop
  const tier: QualityTier = settings.quality === 'auto' ? initialTier(sys.device) : settings.quality;
  const renderer = new Renderer(canvas, defaultWorld(), tier);
  renderer.setQuality(tier, settings.resolutionScale);
  renderer.rig.shakeScale = settings.shake;
  const input = new InputManager(canvas);
  input.sensitivity = settings.sensitivity;
  input.invertY = settings.invertY;
  addEventListener('resize', () => renderer.resize());
  client.welcomed.on((id) => { renderer.localPlayerId = id; });

  const applySettings = (s: SettingsState) => {
    audio.setVolumes(s.sfxVolume, s.musicVolume);
    input.sensitivity = s.sensitivity;
    input.invertY = s.invertY;
    input.bindings = structuredClone({ ...DEFAULT_BINDINGS, ...(s.bindings ?? {}) }) as typeof input.bindings;
    renderer.rig.shakeScale = s.shake;
    const t: QualityTier = s.quality === 'auto' ? renderer.quality.tier : s.quality;
    renderer.setQuality(t, s.resolutionScale);
  };
  applySettings(settings);
  audio.setMuted(platform.getSettings().muteAudio);
  platform.onSettingsChange((s) => audio.setMuted(s.muteAudio));

  const game = new Game(client, renderer, input, store, audio, platform, true);
  const coopId = coopRoom ?? Math.random().toString(36).slice(2, 7);
  const coopUrl = new URL(location.href);
  coopUrl.search = '';
  coopUrl.searchParams.set('coop', coopId);
  coopUrl.searchParams.set('profile', 'p2');
  coopUrl.searchParams.set('name', 'Player2');
  if (useRtc) coopUrl.searchParams.set('net', 'webrtc');
  // On CrazyGames the invite goes through the platform link; locally it opens a second profile tab.
  const coopLink = platform.name === 'crazygames' ? platform.inviteLink({ coop: coopId }) : coopUrl.toString();
  store.set({ coopLink, roomLabel, isHost: !!host });
  if (coopRoom) {
    platform.updateRoom({ roomId: coopRoom, isJoinable: !!host, inviteParams: { coop: coopRoom } });
    addEventListener('pagehide', () => platform.leftRoom());
  }
  // A friend accepted an invite while this tab is already running: reload into their room.
  platform.onJoinRoom((p) => {
    if (!p.coop || p.coop === coopRoom) return;
    const next = new URL(location.href);
    next.searchParams.set('coop', p.coop);
    location.href = next.toString();
  });

  // gameplayStop whenever play is paused: a menu is open, the tab is hidden, or the round ended.
  let started = false;
  const syncGameplay = () => {
    if (!started) return;
    const playing = store.state.menu === 'none' && !store.state.ended && document.visibilityState === 'visible';
    if (playing) platform.gameplayStart(); else platform.gameplayStop();
  };
  store.subscribe(syncGameplay);
  document.addEventListener('visibilitychange', syncGameplay);

  actions = {
    command: (c) => client.sendCommand(c),
    setMenu: (m) => { store.set({ menu: m }); if (m === 'none') game.closeMenu(); else input.exitPointerLock(); },
    resume: () => { audio.unlock(); game.closeMenu(); },
    updateSettings: (patch) => {
      const s = { ...store.state.settings, ...patch };
      store.set({ settings: s });
      applySettings(s);
      void platform.save('settings', JSON.stringify(s));
    },
    touchPress: (a) => { audio.unlock(); input.touchPress(a); },
    touchHold: (a, down) => { if (down) input.touchHeld.add(a); else input.touchHeld.delete(a); },
    touchMove: (x, y) => { input.touchMove = { x, y }; },
    touchLook: (dx, dy) => input.touchLook(dx, dy),
    openCoopTab: () => {
      if (!coopRoom) {
        // Restart this tab as the co-op host, then open the second player's tab.
        const me = new URL(location.href);
        me.searchParams.set('coop', coopId);
        window.open(coopUrl.toString(), '_blank');
        location.href = me.toString();
      } else window.open(coopUrl.toString(), '_blank');
    },
    click: () => audio.play('sfx.ui.click'),
  };
  mount();

  // Unlock audio on the first gesture (iOS).
  const unlock = () => audio.unlock();
  addEventListener('pointerdown', unlock, { once: false });
  addEventListener('keydown', unlock, { once: false });
  canvas.addEventListener('click', () => { if (store.state.menu === 'none' && !showTouch) input.requestPointerLock(); });

  let statAcc = 0;
  game.onFrame = (dt) => {
    host?.update(dt);
    statAcc += dt;
    if (statAcc > 1) {
      statAcc = 0;
      const st = clientTransport.stats();
      const r = renderer.stats();
      store.set({ netInfo: `${r.drawCalls} draws · ${(r.triangles / 1000).toFixed(0)}k tris · net in ${(st.bytesIn / 1024).toFixed(0)} KB` });
    }
  };
  game.onGameplayStart = () => {
    store.set({ loading: null });
    platform.loadingStop();
    started = true;
    syncGameplay();
    showLoginNotices(signIn.robberies, signIn.offlineIncome);
    void backend.markRobberiesSeen(signIn.accountId, signIn.robberies.map((r) => r.id));
  };
  game.start();

  function showLoginNotices(robberies: RobberyRecord[], income: number): void {
    if (income > 0) store.toast(`Your shop earned ${money(income)} while you were away`, 'cash');
    for (const r of robberies.slice(-3)) store.toast(`Your business was robbed by ${r.robberNames.join(' & ')} while you were away (-${money(r.amount)})`, 'bad');
  }

  // Test hooks for Playwright and debugging (read-only state access).
  (window as unknown as Record<string, unknown>).__heist = { client, host, store, renderer, backend, input };
}

/** Async raids (§5.3): robberies of offline shops are recorded through the backend. */
function handleHostEvents(events: SimEvent[], sim: GameHost['sim'], backend: Backend): void {
  for (const e of events) {
    if (e.type === 'robbed') {
      const shop = sim.shops.find((s) => s.id === e.shop);
      const robber = sim.players.get(e.robber);
      if (shop?.offline && robber) void backend.recordOfflineRobbery(shop.ownerAccountId, [robber.accountId], [robber.name], e.amount);
      if (robber && !robber.isBot) backend.logEvent(robber.accountId, 'rob', { amount: e.amount, offline: shop?.offline ?? false });
    } else if (e.type === 'deposit') {
      const p = sim.players.get(e.player);
      if (p && !p.isBot) backend.logEvent(p.accountId, 'deposit', { amount: e.amount });
    } else if (e.type === 'upgrade') {
      const p = sim.players.get(e.player);
      if (p && !p.isBot) backend.logEvent(p.accountId, 'upgrade', { level: e.level });
    }
  }
}

const noopActions: UiActions = {
  command: () => undefined, setMenu: () => undefined, resume: () => undefined, updateSettings: () => undefined, touchPress: () => undefined,
  touchHold: () => undefined, touchMove: () => undefined, touchLook: () => undefined, openCoopTab: () => undefined, click: () => undefined,
};

void boot().catch((e: unknown) => {
  console.error(e);
  const el = document.getElementById('ui');
  if (el) el.innerHTML = `<div class="ended"><h2>Something went wrong</h2><p>${String(e instanceof Error ? e.message : e)}</p></div>`;
});
