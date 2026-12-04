// Browser end-to-end checks (§9). Run after `npm run build`: node tests/e2e/run.mjs
// Serves dist/ with vite preview, then drives Chromium with Playwright.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { stdio: 'ignore' });
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitGameplay(page, timeout = 30000) {
  await page.waitForFunction(() => { const h = window.__heist; return !!h && h.store.state.loading === null && !!h.client.latest()?.self; }, null, { timeout });
}

const launchArgs = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];

try {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE); if (r.ok) break; } catch { /* not up yet */ } await sleep(250); }
  const browser = await chromium.launch({ args: launchArgs });

  // 1. Desktop boot, movement, robbery, deposit, save persistence.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const t0 = Date.now();
    await page.goto(`${BASE}?profile=e2e`);
    await waitGameplay(page);
    check('desktop boots into gameplay', true, `${Date.now() - t0} ms`);
    const pos0 = await page.evaluate(() => { const h = window.__heist; const me = h.client.latest().players.find((p) => p.id === h.client.playerId); return [me.x, me.z]; });
    await page.keyboard.down('KeyW');
    await sleep(1500);
    await page.keyboard.up('KeyW');
    await sleep(300);
    const pos1 = await page.evaluate(() => { const h = window.__heist; const me = h.client.latest().players.find((p) => p.id === h.client.playerId); return [me.x, me.z]; });
    const moved = Math.hypot(pos1[0] - pos0[0], pos1[1] - pos0[1]);
    check('keyboard movement goes through the transport', moved > 3, `${moved.toFixed(1)} m`);
    const tut = await page.evaluate(() => window.__heist.store.state.tutorial);
    check('tutorial moves on after the player walks', !!tut && !tut.startsWith('Welcome'), tut ?? 'none');

    const robbed = await page.evaluate(async () => {
      const h = window.__heist;
      const sim = h.host.sim;
      const me = sim.players.get(h.client.playerId);
      const target = sim.shops.find((s) => s.ownerDuo !== me.duo && s.robbedUntil <= sim.time);
      target.vault = 2000;
      const lot = sim.lotOf(target);
      const until = performance.now() + 30000;
      while (performance.now() < until && me.bag === 0) {
        me.x = lot.registerX; me.z = lot.registerZ; me.y = 0; me.spawnProtectUntil = sim.time + 5; me.health = 100;
        await new Promise((r) => setTimeout(r, 100));
      }
      return me.bag;
    });
    check('robbery fills the money bag', robbed > 0, `$${robbed}`);
    const banked = await page.evaluate(async () => {
      const h = window.__heist;
      const me = h.host.sim.players.get(h.client.playerId);
      const before = me.bank;
      me.x = 0; me.z = 10;
      await new Promise((r) => setTimeout(r, 500));
      return me.bank - before;
    });
    check('bag auto-deposits at the bank', banked >= robbed, `+$${banked}`);
    await sleep(400);
    const popupSeen = await page.evaluate(() => window.__heist.store.state.toasts.some((t) => t.text.startsWith('Deposited')));
    check('deposit notification shown', popupSeen);
    const bank = await page.evaluate(() => { const h = window.__heist; h.host.saveAll(); return h.host.sim.players.get(h.client.playerId).bank; });
    await sleep(500);
    await page.reload();
    await waitGameplay(page);
    const bankAfter = await page.evaluate(() => window.__heist.client.latest().self.bank);
    check('save persists after reload', bankAfter >= bank && bank > 0, `bank ${bank} -> ${bankAfter}`);
    const perf = await page.evaluate(() => ({ fps: window.__heist.store.state.fps, ...window.__heist.renderer.stats() }));
    check('render stats', true, `fps ${perf.fps.toFixed(0)} (software GL), draw calls ${perf.drawCalls}, tris ${perf.triangles}`);
    await page.screenshot({ path: 'test-results/desktop.png' });
    check('no page errors (desktop)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 1b. Driving: enter with E, drive, handbrake drift leaves skid marks.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}?profile=drive${Date.now() % 100000}`);
    await waitGameplay(page);
    await page.evaluate(() => {
      const h = window.__heist; const sim = h.host.sim; const me = sim.players.get(h.client.playerId);
      const car = sim.vehicles.get(me.activeVehicle);
      car.x = car.px = -70; car.z = car.pz = 30; car.yaw = car.pyaw = Math.PI / 2; car.speed = 0;
      me.x = -70; me.z = 32; me.y = 0;
    });
    await sleep(300);
    await page.keyboard.press('KeyE');
    await sleep(300);
    const seated = await page.evaluate(() => { const h = window.__heist; return h.host.sim.players.get(h.client.playerId).seat; });
    check('E enters your car as the driver', seated === 0, `seat ${seated}`);
    await page.keyboard.down('KeyW');
    await sleep(1800);
    await page.keyboard.down('KeyD');
    await page.keyboard.down('Space');
    let maxSlip = 0;
    for (let i = 0; i < 8; i++) { await sleep(100); maxSlip = Math.max(maxSlip, await page.evaluate(() => { const h = window.__heist; const me = h.host.sim.players.get(h.client.playerId); return Math.abs(h.host.sim.vehicles.get(me.vehicle).slip); })); }
    await page.screenshot({ path: 'test-results/drift.png' });
    await page.keyboard.up('Space'); await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW');
    check('handbrake drift slides the car', maxSlip > 2, `max slip ${maxSlip.toFixed(1)} m/s`);
    check('no page errors (driving)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 1c. Combat feedback: getting hit shows a direction marker and a kill lands in the kill feed.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}?profile=combat${Date.now() % 100000}`);
    await waitGameplay(page);
    await page.evaluate(() => {
      const h = window.__heist; const sim = h.host.sim; const me = sim.players.get(h.client.playerId);
      const foe = [...sim.players.values()].find((p) => p.duo !== me.duo);
      me.x = -30; me.z = 30; me.spawnProtectUntil = 0;
      foe.x = -22; foe.z = 30; foe.spawnProtectUntil = 0;
      // The foe shoots you once, then you take them down.
      sim.emit({ type: 'damage', target: me.id, attacker: foe.id, amount: 20, headshot: false, x: me.x, y: 2, z: me.z });
      me.health = 25; me.lastHurtAt = sim.time;
      foe.health = 1;
      sim.kill(foe, me, 'pistol');
    });
    await sleep(500);
    const ui = await page.evaluate(() => { const s = window.__heist.store.state; return { marks: s.hurtMarks.length, feed: s.killFeed.map((k) => k.mine) }; });
    check('hit direction marker shows when you are shot', ui.marks > 0, JSON.stringify(ui));
    check('kill feed lists your takedown', ui.feed.includes('kill'), JSON.stringify(ui.feed));
    // Walk up to an enemy shop: the shop card explains what to do.
    await page.evaluate(() => { const h = window.__heist; const sim = h.host.sim; const me = sim.players.get(h.client.playerId); const shop = sim.shops.find((s) => s.ownerDuo !== me.duo); const lot = sim.lotOf(shop); me.health = 100; me.x = lot.doorX; me.z = lot.doorZ; });
    await sleep(500);
    const card = await page.locator('.shop-card').textContent().catch(() => null);
    check('shop card shows at an enemy shop', !!card && /rob|robbed/i.test(card), card ?? 'none');
    await page.screenshot({ path: 'test-results/combat.png' });
    check('no page errors (combat)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 2. Mobile emulation: touch controls from system info.
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}?profile=mobile`);
    await waitGameplay(page);
    const touch = await page.locator('.touch .tbtn.fire').count();
    check('mobile boots with touch controls', touch === 1);
    const tier = await page.evaluate(() => window.__heist.renderer.quality.tier);
    check('mobile starts on low quality tier', tier === 'low', tier);
    await page.screenshot({ path: 'test-results/mobile.png' });
    check('no page errors (mobile)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 3. Two-tab local co-op over BroadcastChannel.
  {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const room = `e2e${Date.now() % 100000}`;
    const a = await ctx.newPage();
    await a.goto(`${BASE}?coop=${room}&profile=p1&name=HostTab`);
    await waitGameplay(a);
    const b = await ctx.newPage();
    await b.goto(`${BASE}?coop=${room}&profile=p2&name=GuestTab`);
    await waitGameplay(b);
    await sleep(1000);
    const info = await b.evaluate(() => { const h = window.__heist; const s = h.client.latest(); const me = s.players.find((p) => p.id === h.client.playerId); const host = s.players.find((p) => p.name === 'HostTab'); return { me: me?.name, myDuo: me?.duo, hostDuo: host?.duo, humans: s.players.filter((p) => !p.bot).length, isHost: !!h.host }; });
    check('second tab joins the host tab as a client', !info.isHost && info.humans === 2, JSON.stringify(info));
    check('both tabs are in the same duo', info.myDuo === info.hostDuo);
    const g0 = await a.evaluate(() => { const s = window.__heist.client.latest(); const g = s.players.find((p) => p.name === 'GuestTab'); return [g.x, g.z]; });
    await b.bringToFront();
    await b.keyboard.down('KeyW');
    await sleep(1200);
    await b.keyboard.up('KeyW');
    await sleep(400);
    const g1 = await a.evaluate(() => { const s = window.__heist.client.latest(); const g = s.players.find((p) => p.name === 'GuestTab'); return [g.x, g.z]; });
    const gm = Math.hypot(g1[0] - g0[0], g1[1] - g0[1]);
    check('host tab sees the guest tab move', gm > 2, `${gm.toFixed(1)} m`);
    const st = await b.evaluate(() => window.__heist.client['transport'].stats());
    check('co-op bandwidth (guest downstream)', true, `${(st.bytesIn / 1024).toFixed(0)} KB total`);
    await ctx.close();
  }
  // 4. Two-tab co-op over real WebRTC data channels (P7; signaling via BroadcastChannel).
  {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const room = `rtc${Date.now() % 100000}`;
    const a = await ctx.newPage();
    await a.goto(`${BASE}?coop=${room}&net=webrtc&profile=r1&name=RtcHost`);
    await waitGameplay(a);
    const b = await ctx.newPage();
    const errs = [];
    b.on('pageerror', (e) => errs.push(e.message));
    await b.goto(`${BASE}?coop=${room}&net=webrtc&profile=r2&name=RtcGuest`);
    await waitGameplay(b);
    await sleep(1000);
    const info = await b.evaluate(() => { const h = window.__heist; const s = h.client.latest(); return { humans: s.players.filter((p) => !p.bot).length, isHost: !!h.host, transport: h.client['transport'].constructor.name }; });
    check('WebRTC: second tab joins over a data channel', !info.isHost && info.humans === 2, JSON.stringify(info));
    const g0 = await a.evaluate(() => { const g = window.__heist.client.latest().players.find((p) => p.name === 'RtcGuest'); return [g.x, g.z]; });
    await b.bringToFront();
    await b.keyboard.down('KeyW'); await sleep(1200); await b.keyboard.up('KeyW'); await sleep(400);
    const g1 = await a.evaluate(() => { const g = window.__heist.client.latest().players.find((p) => p.name === 'RtcGuest'); return [g.x, g.z]; });
    const gm = Math.hypot(g1[0] - g0[0], g1[1] - g0[1]);
    check('WebRTC: host sees the guest move', gm > 2, `${gm.toFixed(1)} m`);
    const st = await b.evaluate(() => window.__heist.client['transport'].stats());
    const secs = await b.evaluate(() => performance.now() / 1000);
    check('WebRTC: guest downstream bandwidth', true, `${(st.bytesIn / 1024 / secs).toFixed(1)} KB/s average`);
    check('no page errors (WebRTC guest)', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  // 7. CrazyGames SDK v3 events (P10): the SDK script is replaced by a recording fake.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const fake = `window.__cg = [];
      const rec = (n) => (...a) => { window.__cg.push(a.length ? n + ' ' + JSON.stringify(a[0]) : n); };
      window.CrazyGames = { SDK: { environment: 'local', init: async () => rec('init')(),
        game: { gameplayStart: rec('gameplayStart'), gameplayStop: rec('gameplayStop'), loadingStart: rec('loadingStart'), loadingStop: rec('loadingStop'),
          happytime: rec('happytime'), inviteLink: (p) => 'https://www.crazygames.com/game/x?' + new URLSearchParams(p), getInviteParam: () => null, inviteParams: null,
          updateRoom: rec('updateRoom'), leftRoom: rec('leftRoom'), isInstantMultiplayer: true, settings: { muteAudio: false, disableChat: false },
          addSettingsChangeListener: () => {}, addJoinRoomListener: () => {} },
        user: { isUserAccountAvailable: true, getUser: async () => null, getUserToken: async () => { throw { code: 'userNotAuthenticated' }; },
          systemInfo: { device: { type: 'desktop' }, browser: { name: 'Chrome' }, os: { name: 'Linux' } } },
        data: { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = v; } },
        ad: { requestAd: rec('requestAd') } } };`;
    await ctx.route('https://sdk.crazygames.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}?platform=crazygames&profile=cg`);
    await waitGameplay(page);
    await sleep(500);
    const ev = () => page.evaluate(() => window.__cg.slice());
    let calls = await ev();
    const idx = (n) => calls.findIndex((c) => c.startsWith(n));
    check('CrazyGames: init, loadingStart, loadingStop, gameplayStart in order', idx('init') === 0 && idx('loadingStart') > idx('init') && idx('loadingStop') > idx('loadingStart') && idx('gameplayStart') > idx('loadingStop'), calls.join(', '));
    check('CrazyGames: instant multiplayer starts a joinable room', calls.some((c) => c.startsWith('updateRoom') && c.includes('"isJoinable":true')), calls.find((c) => c.startsWith('updateRoom')) ?? 'none');
    check('CrazyGames: invite link comes from the SDK', (await page.evaluate(() => window.__heist.store.state.coopLink)).startsWith('https://www.crazygames.com/'));
    await page.evaluate(() => window.__heist.store.set({ menu: 'settings' }));
    await sleep(200);
    await page.evaluate(() => window.__heist.store.set({ menu: 'none' }));
    await sleep(200);
    calls = await ev();
    const tail = calls.filter((c) => c.startsWith('gameplay')).slice(-2);
    check('CrazyGames: menu open sends gameplayStop, closing it sends gameplayStart', tail[0] === 'gameplayStop' && tail[1] === 'gameplayStart', tail.join(', '));
    check('CrazyGames: no ads requested while ads are flagged off', !calls.includes('requestAd'));
    check('no page errors (CrazyGames)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
} catch (e) {
  check('e2e run', false, String(e?.message ?? e));
} finally {
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
