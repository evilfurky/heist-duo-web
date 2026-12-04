import { afterEach, describe, expect, it } from 'vitest';
import { CrazyGamesPlatform } from '../../src/platform/CrazyGamesPlatform';

/** A fake of the CrazyGames SDK v3 surface, shaped like docs.crazygames.com/sdk/html5-v3. */
function fakeSdk(opts: { environment?: string; signedIn?: boolean; instant?: boolean; inviteParams?: Record<string, string> | null } = {}) {
  const calls: string[] = [];
  const data = new Map<string, string>();
  const settingsListeners: ((s: { muteAudio: boolean; disableChat: boolean }) => void)[] = [];
  const joinListeners: ((p: Record<string, string>) => void)[] = [];
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const sdk = {
    environment: opts.environment ?? 'crazygames',
    init: async () => { calls.push('init'); },
    game: {
      gameplayStart: () => calls.push('gameplayStart'), gameplayStop: () => calls.push('gameplayStop'),
      loadingStart: () => calls.push('loadingStart'), loadingStop: () => calls.push('loadingStop'),
      happytime: () => calls.push('happytime'),
      inviteLink: (p: Record<string, string>) => `https://www.crazygames.com/game/heist-duo?${new URLSearchParams(p)}`,
      getInviteParam: (k: string) => opts.inviteParams?.[k] ?? null,
      inviteParams: opts.inviteParams ?? null,
      updateRoom: (info: unknown) => calls.push(`updateRoom ${JSON.stringify(info)}`),
      leftRoom: () => calls.push('leftRoom'),
      addJoinRoomListener: (cb: (p: Record<string, string>) => void) => joinListeners.push(cb),
      removeJoinRoomListener: () => undefined,
      isInstantMultiplayer: !!opts.instant,
      settings: { muteAudio: false, disableChat: true },
      addSettingsChangeListener: (cb: (s: { muteAudio: boolean; disableChat: boolean }) => void) => settingsListeners.push(cb),
    },
    user: {
      isUserAccountAvailable: true,
      getUser: async () => (opts.signedIn ? { username: 'Furry', profilePictureUrl: 'p.png' } : null),
      getUserToken: async () => `${b64({ alg: 'RS256' })}.${b64({ userId: 'u42', username: 'Furry', exp: 9e9 })}.sig`,
      systemInfo: { device: { type: 'mobile' }, browser: { name: 'Chrome' }, os: { name: 'Android' } },
    },
    data: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } },
    ad: { requestAd: () => calls.push('requestAd') },
  };
  return { sdk, calls, data, settingsListeners, joinListeners };
}

const g = globalThis as unknown as { window?: unknown; CrazyGames?: unknown; localStorage?: unknown };
function install(f: ReturnType<typeof fakeSdk>) {
  g.window = globalThis;
  g.CrazyGames = { SDK: f.sdk };
}
afterEach(() => { delete g.CrazyGames; delete g.window; });

describe('CrazyGamesPlatform against the SDK v3 surface', () => {
  it('signs in with the id from the user token and keeps the local guest id for merging', async () => {
    const f = fakeSdk({ signedIn: true });
    install(f);
    const p = new CrazyGamesPlatform();
    await p.init();
    const u = await p.getUser();
    expect(u).toMatchObject({ id: 'u42', username: 'Furry', isGuest: false });
    expect(u?.token).toBeTruthy();
    expect(u?.guestId).toMatch(/^guest-/);
    expect(p.systemInfo()).toEqual({ device: 'mobile', browser: 'Chrome', os: 'Android' });
  });

  it('falls back to a guest when nobody is signed in', async () => {
    install(fakeSdk({ signedIn: false }));
    const p = new CrazyGamesPlatform();
    await p.init();
    expect((await p.getUser())?.isGuest).toBe(true);
  });

  it('sends gameplay events once per change, plus room, invite and settings calls', async () => {
    const f = fakeSdk({ inviteParams: { coop: 'abc123' }, instant: true });
    install(f);
    const p = new CrazyGamesPlatform();
    await p.init();
    p.loadingStart(); p.loadingStop();
    p.gameplayStart(); p.gameplayStart(); p.gameplayStop(); p.gameplayStop();
    expect(f.calls.filter((c) => c.startsWith('gameplay'))).toEqual(['gameplayStart', 'gameplayStop']);
    expect(p.getInviteParam('coop')).toBe('abc123');
    expect(p.isInstantMultiplayer()).toBe(true);
    expect(p.inviteLink({ coop: 'abc123' })).toContain('coop=abc123');
    p.updateRoom({ roomId: 'abc123', isJoinable: true, inviteParams: { coop: 'abc123' } });
    p.leftRoom();
    expect(f.calls).toContain('leftRoom');
    expect(f.calls.some((c) => c.startsWith('updateRoom') && c.includes('"isJoinable":true'))).toBe(true);
    const joined: string[] = [];
    p.onJoinRoom((x) => joined.push(x.coop!));
    f.joinListeners.forEach((cb) => cb({ coop: 'zzz' }));
    expect(joined).toEqual(['zzz']);
    expect(p.getSettings()).toEqual({ muteAudio: false, disableChat: true });
    const muted: boolean[] = [];
    p.onSettingsChange((s) => muted.push(s.muteAudio));
    f.settingsListeners.forEach((cb) => cb({ muteAudio: true, disableChat: true }));
    expect(muted).toEqual([true]);
    await p.save('settings', '{"a":1}');
    expect(await p.load('settings')).toBe('{"a":1}');
  });

  it('ads are off by the feature flag, so no ad is requested', async () => {
    const f = fakeSdk();
    install(f);
    const p = new CrazyGamesPlatform();
    await p.init();
    expect(await p.showRewarded('rewarded_double_vault' as never)).toBe(false);
    await p.showMidgame('midgame_respawn' as never);
    expect(f.calls).not.toContain('requestAd');
  });

  it('a disabled SDK (other domains) behaves like the local platform', async () => {
    const f = fakeSdk({ environment: 'disabled' });
    install(f);
    const p = new CrazyGamesPlatform();
    await p.init();
    p.gameplayStart();
    expect(f.calls).not.toContain('gameplayStart');
    expect((await p.getUser())?.isGuest).toBe(true);
  });
});
