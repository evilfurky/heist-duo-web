import { useEffect, useRef, useState } from 'preact/hooks';
import { BUSINESS_TYPES, BUSINESS_TYPE_ORDER } from '../content/businessTypes';
import { ECONOMY } from '../content/economy';
import { MAP } from '../content/map';
import { MAX_SHOP_LEVEL, shopLevel } from '../content/shopLevels';
import { VEHICLES, VEHICLE_ORDER } from '../content/vehicles';
import { WEAPONS, WEAPON_ORDER } from '../content/weapons';
import { ACTION_LABELS, DEFAULT_BINDINGS, keyLabel, type Action } from '../input/actions';
import type { Command } from '../sim/types';
import type { MenuId, SettingsState, UiState, UiStore } from './store';
import { TouchControls } from './TouchControls';

export interface UiActions {
  command(c: Command): void;
  setMenu(m: MenuId): void;
  resume(): void;
  updateSettings(s: Partial<SettingsState>): void;
  touchPress(a: Action): void;
  touchHold(a: Action, down: boolean): void;
  touchMove(x: number, y: number): void;
  touchLook(dx: number, dy: number): void;
  openCoopTab(): void;
  click(): void;
}

const money = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;

function useStore(store: UiStore): UiState {
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((x) => x + 1)), [store]);
  return store.state;
}

export function Hud({ store, actions }: { store: UiStore; actions: UiActions }) {
  const s = useStore(store);
  const self = s.snap?.self;
  const me = s.snap?.players.find((p) => p.id === s.myId);
  if (s.loading) return <div class="loading"><div class="logo">HEIST <span>DUO</span></div><div class="bar"><i /></div><p>{s.loading}</p></div>;
  if (s.ended) return <div class="ended"><h2>Session ended</h2><p>{s.ended}</p><button class="btn buy" onClick={() => location.reload()}>Play again</button></div>;
  if (!s.snap || !self || !me) return null;
  const myShop = s.snap.shops.find((x) => x.owner === s.myId);
  const robbing = s.snap.shops.find((x) => x.robber === s.myId && x.rob > 0);
  const myShopRobbed = myShop && myShop.robber >= 0 && myShop.rob > 0;
  const weapon = self.weapons[self.equipped];
  const now = s.snap.time;

  return (
    <div class={`hud ${s.showTouch ? 'touch-on' : ''}`}>
      <div class="top-right">
        <div class="money cash" title="Cash (wallet)"><b>CASH</b>{money(self.cash)}</div>
        <div class="money bank" title="Bank balance"><b>BANK</b>{money(self.bank)}</div>
        {self.bag > 0 && <div class="money bag pulse" title="Money bag: deliver it to the bank"><b>BAG</b>{money(self.bag)}</div>}
      </div>
      <Minimap state={s} />
      <div class="room-label">{s.roomLabel}</div>
      {s.settings.showFps && <div class="fps">{Math.round(s.fps)} FPS · {s.netInfo}</div>}
      <Quests state={s} />
      <div class="health"><div class="fill" style={{ width: `${Math.max(0, me.hp)}%` }} /><span>{Math.max(0, me.hp)} HP</span></div>
      <div class="hotbar">
        {self.weapons.map((w, i) => (
          <div class={`slot ${i === self.equipped ? 'active' : ''}`} onClick={() => actions.command({ type: 'equip', slot: i })} key={w}>
            <small>{i + 1}</small>
            <b>{WEAPONS[w].name}</b>
            <span>{self.mag[w] ?? 0} / {self.ammo[w] ?? 0}</span>
          </div>
        ))}
      </div>
      {weapon && me.reloading && <div class="reloading">Reloading…</div>}
      {!s.showTouch && me.alive && me.veh < 0 && <Crosshair gap={s.crosshairGap} hit={s.crosshairHit} />}
      {s.showTouch && me.alive && me.veh < 0 && s.crosshairHit > 0 && <Crosshair gap={s.crosshairGap} hit={s.crosshairHit} />}
      <HurtOverlay state={s} hp={me.alive ? me.hp : 100} />
      <KillFeed entries={s.killFeed} />
      {robbing && <Progress label={`Robbing ${s.snap.shops.find((x) => x.id === robbing.id)?.ownerName}'s shop`} value={robbing.rob} color="#ffd23f" />}
      {myShopRobbed && <Progress label="Your shop is being robbed! Defend it!" value={myShop.rob} color="#ff3b3b" />}
      {s.prompt && <div class="prompt">{s.prompt}</div>}
      <NearbyShop state={s} />
      {s.tutorial && <div class="tutorial"><span class="tag">TUTORIAL</span>{s.tutorial}</div>}
      {s.objective && <Objective o={s.objective} />}
      <div class="toasts">{s.toasts.map((t) => <div key={t.id} class={`toast ${t.kind}`}>{t.text}</div>)}</div>
      {s.popup && <div key={s.popup.id} class={`popup ${s.popup.kind}`}><div class="title">{s.popup.title}</div><div class="sub">{s.popup.subtitle}</div><div class="score">{s.popup.score}</div></div>}
      {!me.alive && <div class="dead"><h2>WASTED</h2><p>Respawning at the hospital in {Math.max(0, Math.ceil(self.respawnAt - now))}…</p></div>}
      {s.showTouch && <TouchControls actions={actions} inVehicle={me.veh >= 0} />}
      {!s.showTouch && !s.pointerLocked && s.menu === 'none' && <div class="click-to-play" onClick={() => actions.resume()}><b>Click to play</b><span>WASD move · Mouse aim · LMB shoot · E car · B business · Esc menu</span></div>}
      <div class="corner-buttons">
        {!s.showTouch && <button class="btn small" onClick={() => actions.setMenu('business')}>Business <kbd>B</kbd></button>}
        <button class="btn small" onClick={() => actions.setMenu('pause')}>Menu</button>
      </div>
      {s.menu !== 'none' && <Menus state={s} actions={actions} />}
    </div>
  );
}

function Progress({ label, value, color }: { label: string; value: number; color: string }) {
  return <div class="progress"><span>{label}</span><div class="track"><div class="fill" style={{ width: `${Math.min(100, value * 100)}%`, background: color }} /></div></div>;
}

function Objective({ o }: { o: NonNullable<UiState['objective']> }) {
  if (o.onScreen) return <div class="objective-marker" style={{ left: `${o.x}px`, top: `${o.y}px` }}><i />{o.text}</div>;
  return <div class="objective-edge" style={{ left: `${o.x}px`, top: `${o.y}px`, transform: `translate(-50%,-50%) rotate(${o.angle}rad)` }}>➤</div>;
}

function Quests({ state }: { state: UiState }) {
  const q = state.snap?.self?.quests ?? [];
  return (
    <div class="quests">
      <h4>QUESTS</h4>
      {q.map((x, i) => (
        <div class="quest" key={`${x.templateId}-${i}`}>
          <span>{x.text}</span>
          <div class="track"><div class="fill" style={{ width: `${(x.progress / x.goal) * 100}%` }} /></div>
          <small>{Math.floor(x.progress).toLocaleString('en-US')} / {x.goal.toLocaleString('en-US')} · reward {money(x.reward)}</small>
        </div>
      ))}
    </div>
  );
}

function Minimap({ state }: { state: UiState }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const snap = state.snap;
    if (!c || !snap) return;
    const g = c.getContext('2d');
    if (!g) return;
    const size = c.width;
    const me = snap.players.find((p) => p.id === state.myId);
    if (!me) return;
    const range = 110;
    const scale = size / (range * 2);
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#2d78b8'; g.fillRect(0, 0, size, size);
    // Rotate with the camera: camera forward points up, camera right points right.
    const cy = Math.cos(state.cameraYaw), sy = Math.sin(state.cameraYaw);
    const a = -scale * cy, cc = scale * sy, b = -scale * sy, d = -scale * cy;
    g.setTransform(a, b, cc, d, size / 2 - (a * me.x + cc * me.z), size / 2 - (b * me.x + d * me.z));
    g.fillStyle = '#8ccf6a'; g.beginPath(); g.arc(0, 0, MAP.islandRadius, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#4a4f58';
    for (const r of MAP.roads) { g.lineWidth = r.width; g.beginPath(); g.moveTo(r.ax, r.az); g.lineTo(r.bx, r.bz); g.stroke(); }
    g.fillStyle = '#b8b2a8';
    for (const b of MAP.buildings) { const w = b.facing % 2 ? b.d : b.w, d = b.facing % 2 ? b.w : b.d; g.fillRect(b.x - w / 2, b.z - d / 2, w, d); }
    for (const sh of snap.shops) {
      const lot = MAP.lots.find((l) => l.id === sh.lotId);
      if (!lot) continue;
      g.fillStyle = sh.owner === state.myId ? '#34d27b' : sh.ownerDuo === me.duo ? '#3d8bff' : sh.cooldown > 0 ? '#888' : '#ff4040';
      g.fillRect(lot.x - 7, lot.z - 7, 14, 14);
    }
    const bank = MAP.pads.find((p) => p.kind === 'bankDeposit');
    if (bank) { g.fillStyle = '#f2b632'; g.beginPath(); g.arc(bank.x, bank.z, 6, 0, Math.PI * 2); g.fill(); }
    let nearest: { x: number; z: number; d: number } | null = null;
    for (const p of snap.players) {
      if (!p.alive || p.id === me.id) continue;
      const ally = p.duo === me.duo;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if (!ally && d > 80) continue;
      if (!ally && (!nearest || d < nearest.d)) nearest = { x: p.x, z: p.z, d };
      g.fillStyle = ally ? '#3d8bff' : '#ff3b3b';
      g.beginPath(); g.arc(p.x, p.z, 3.2 / scale * 0.9, 0, Math.PI * 2); g.fill();
    }
    // Nearest enemy pulses so a threat is easy to spot.
    if (nearest) {
      const k = (performance.now() % 1000) / 1000;
      g.strokeStyle = `rgba(255, 59, 59, ${1 - k})`; g.lineWidth = 2 / scale;
      g.beginPath(); g.arc(nearest.x, nearest.z, (3.2 + k * 9) / scale, 0, Math.PI * 2); g.stroke();
    }
    g.restore();
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Player arrow (always points up: map rotates with the camera).
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(size / 2, size / 2 - 8); g.lineTo(size / 2 + 6, size / 2 + 6); g.lineTo(size / 2, size / 2 + 2); g.lineTo(size / 2 - 6, size / 2 + 6); g.closePath(); g.fill(); g.stroke();
  });
  return <canvas class="minimap" ref={ref} width={170} height={170} />;
}

function Menus({ state, actions }: { state: UiState; actions: UiActions }) {
  const close = () => actions.setMenu('none');
  return (
    <div class="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="modal">
        <button class="close" onClick={close}>✕</button>
        {state.menu === 'business' && <BusinessMenu state={state} actions={actions} />}
        {state.menu === 'gunshop' && <GunShopMenu state={state} actions={actions} />}
        {state.menu === 'vehicles' && <VehicleMenu state={state} actions={actions} />}
        {state.menu === 'parking' && <ParkingMenu state={state} actions={actions} />}
        {state.menu === 'pause' && <PauseMenu state={state} actions={actions} />}
        {state.menu === 'settings' && <SettingsMenu state={state} actions={actions} />}
        {state.menu === 'coop' && <CoopMenu state={state} actions={actions} />}
      </div>
    </div>
  );
}

function BusinessMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  const self = state.snap?.self;
  const shop = state.snap?.shops.find((x) => x.owner === state.myId);
  if (!self || !shop) return null;
  const def = shopLevel(shop.level);
  const next = shop.level < MAX_SHOP_LEVEL ? shopLevel(shop.level + 1) : null;
  const income = def.incomePerMinute * BUSINESS_TYPES[shop.business].incomeMultiplier;
  return (
    <div>
      <h2>Business Management</h2>
      <div class="stats">
        <div><b>Shop level</b><span>{shop.level} / {MAX_SHOP_LEVEL}</span></div>
        <div><b>Income</b><span>{money(income)}/min</span></div>
        <div><b>Vault</b><span>{money(shop.vault)} / {money(def.vaultCap)}</span></div>
        <div><b>Security</b><span>×{def.securityMultiplier.toFixed(2)}</span></div>
      </div>
      <p class="hint">Stand in your own register circle to collect the vault into your bank.</p>
      {next ? (
        <button class={`btn buy shine ${self.bank < next.upgradeCost ? 'disabled' : ''}`} onClick={() => { actions.click(); actions.command({ type: 'upgradeShop' }); }}>
          Upgrade to Level {next.level} · {money(next.upgradeCost)} <small>(bank)</small>
        </button>
      ) : <div class="maxed">Max level reached!</div>}
      <h3>Business type</h3>
      <div class="row">
        {BUSINESS_TYPE_ORDER.map((id) => {
          const b = BUSINESS_TYPES[id];
          const locked = shop.level < b.unlockLevel;
          const active = shop.business === id;
          return (
            <button key={id} class={`card ${active ? 'active' : ''} ${locked ? 'locked' : ''}`} onClick={() => !locked && !active && actions.command({ type: 'setBusiness', business: id })}>
              <b style={{ color: `#${b.color.toString(16).padStart(6, '0')}` }}>{b.name}</b>
              <span>Income ×{b.incomeMultiplier}</span>
              <small>{active ? 'Active' : locked ? `Unlocks at Level ${b.unlockLevel}` : b.switchCost ? money(b.switchCost) : 'Free'}</small>
            </button>
          );
        })}
      </div>
      <label class="toggle"><input type="checkbox" checked={shop.vault >= 0 && self.offlineIncome} onChange={() => actions.command({ type: 'toggleOfflineIncome' })} /> Offline income (also allows offline robberies of your shop)</label>
    </div>
  );
}

function GunShopMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  const self = state.snap?.self;
  if (!self) return null;
  return (
    <div>
      <h2>Gun Shop</h2>
      <p class="hint">Paid with cash. Withdraw cash at the bank with <kbd>F</kbd>.</p>
      <div class="grid">
        {WEAPON_ORDER.map((id) => {
          const w = WEAPONS[id];
          const owned = self.weapons.includes(id);
          return (
            <div class="card" key={id}>
              <b>{w.name}</b>
              <span>DMG {w.damage}{w.pellets > 1 ? `×${w.pellets}` : ''} · {w.fireRate}/s · {w.range} m</span>
              {owned ? (
                <button class={`btn buy ${self.cash < w.ammoPrice ? 'disabled' : ''}`} onClick={() => { actions.click(); actions.command({ type: 'buyAmmo', weapon: id }); }}>Ammo +{w.ammoPack} · {money(w.ammoPrice)}</button>
              ) : (
                <button class={`btn buy shine ${self.cash < w.price ? 'disabled' : ''}`} onClick={() => { actions.click(); actions.command({ type: 'buyWeapon', weapon: id }); }}>Buy · {money(w.price)}</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VehicleMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  const self = state.snap?.self;
  if (!self) return null;
  return (
    <div>
      <h2>Car Dealer</h2>
      <p class="hint">Paid from your bank. A new car spawns outside.</p>
      <div class="grid">
        {VEHICLE_ORDER.map((id) => {
          const v = VEHICLES[id];
          const owned = self.ownedVehicles.includes(id);
          return (
            <div class="card" key={id}>
              <b>{v.name}</b>
              <span>Top speed {Math.round(v.maxSpeed * 3.6)} km/h · {v.seats} seats</span>
              {owned ? <small>Owned</small> : <button class={`btn buy shine ${self.bank < v.price ? 'disabled' : ''}`} onClick={() => { actions.click(); actions.command({ type: 'buyVehicle', vehicle: id }); }}>Buy · {money(v.price)}</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ParkingMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  const self = state.snap?.self;
  if (!self || !state.padId) return null;
  return (
    <div>
      <h2>Parking</h2>
      <p class="hint">Pick a car to park here. Your old car is replaced.</p>
      <div class="row">
        {self.ownedVehicles.map((id) => (
          <button key={id} class="card" onClick={() => { actions.click(); actions.command({ type: 'spawnVehicle', vehicle: id, padId: state.padId ?? '' }); actions.setMenu('none'); }}>
            <b>{VEHICLES[id].name}</b><small>Spawn</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function PauseMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  const snap = state.snap;
  return (
    <div>
      <h2>Heist Duo</h2>
      <div class="col">
        <button class="btn buy" onClick={() => actions.resume()}>Resume</button>
        <button class="btn" onClick={() => actions.setMenu('settings')}>Settings</button>
        <button class="btn" onClick={() => actions.setMenu('coop')}>Play with a friend (2 tabs)</button>
        <button class="btn" onClick={() => actions.command({ type: 'callCar' })}>Call your car ({money(ECONOMY.callCarCost)}) <kbd>C</kbd></button>
      </div>
      {snap && (
        <table class="scores">
          <thead><tr><th>Duo</th><th>Player</th><th>Shop</th><th>K</th><th>D</th></tr></thead>
          <tbody>
            {snap.duos.flatMap((d) => d.members.map((m) => snap.players.find((p) => p.id === m)).filter(Boolean).map((p) => (
              <tr key={p!.id} class={p!.id === state.myId ? 'me' : ''}>
                <td style={{ color: `#${d.color.toString(16).padStart(6, '0')}` }}>{d.name}</td>
                <td>{p!.name}{p!.bot ? ' (bot)' : ''}</td>
                <td>Lv {snap.shops.find((s) => s.id === p!.shopId)?.level ?? '-'}</td>
                <td>{p!.kills}</td><td>{p!.deaths}</td>
              </tr>
            )))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function SettingsMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  const st = state.settings;
  const [listening, setListening] = useState<Action | null>(null);
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.code !== 'Escape') {
        const next = { ...(st.bindings ?? DEFAULT_BINDINGS) } as Record<Action, string[]>;
        // A key belongs to one action: take it away from any other action first.
        for (const k of Object.keys(next) as Action[]) if (k !== listening && next[k].includes(e.code)) next[k] = next[k].filter((c) => c !== e.code);
        next[listening] = [e.code];
        actions.updateSettings({ bindings: next });
      }
      setListening(null);
    };
    addEventListener('keydown', onKey, { capture: true });
    return () => removeEventListener('keydown', onKey, { capture: true });
  }, [listening, st.bindings]);
  const slider = (label: string, key: keyof SettingsState, min: number, max: number, step: number) => (
    <label class="slider">{label}<input type="range" min={min} max={max} step={step} value={st[key] as number} onInput={(e) => actions.updateSettings({ [key]: Number((e.target as HTMLInputElement).value) })} /><span>{(st[key] as number).toFixed(2)}</span></label>
  );
  return (
    <div>
      <h2>Settings</h2>
      <h3>Audio</h3>
      {slider('Sound effects', 'sfxVolume', 0, 1, 0.05)}
      {slider('Music', 'musicVolume', 0, 1, 0.05)}
      <h3>Graphics</h3>
      <div class="row">
        {(['auto', 'low', 'medium', 'high'] as const).map((q) => <button key={q} class={`btn small ${st.quality === q ? 'active' : ''}`} onClick={() => actions.updateSettings({ quality: q })}>{q}</button>)}
      </div>
      {slider('Resolution scale', 'resolutionScale', 0.5, 1, 0.05)}
      {slider('Camera shake', 'shake', 0, 1.5, 0.05)}
      <label class="toggle"><input type="checkbox" checked={st.showFps} onChange={() => actions.updateSettings({ showFps: !st.showFps })} /> Show FPS and network stats</label>
      <h3>Controls</h3>
      {slider('Look sensitivity', 'sensitivity', 0.2, 3, 0.05)}
      <label class="toggle"><input type="checkbox" checked={st.invertY} onChange={() => actions.updateSettings({ invertY: !st.invertY })} /> Invert Y</label>
      <div class="bindings">
        {(Object.keys(DEFAULT_BINDINGS) as Action[]).map((a) => (
          <div key={a}>
            <span>{ACTION_LABELS[a]}</span>
            <button class={`kbd ${listening === a ? 'listening' : ''}`} onClick={() => setListening(a)} title="Click, then press a key">
              {listening === a ? 'Press a key…' : (st.bindings?.[a] ?? DEFAULT_BINDINGS[a]).map(keyLabel).join(' / ')}
            </button>
          </div>
        ))}
      </div>
      {st.bindings && <button class="btn small" onClick={() => actions.updateSettings({ bindings: undefined })}>Reset keys</button>}
      <button class="btn" onClick={() => actions.setMenu('pause')}>Back</button>
    </div>
  );
}

function CoopMenu({ state, actions }: { state: UiState; actions: UiActions }) {
  return (
    <div>
      <h2>Local co-op test (2 tabs)</h2>
      <p class="hint">Opens a second tab in this browser that joins your room as a second player and teams up with you. Online multiplayer comes later.</p>
      <button class="btn buy shine" onClick={() => actions.openCoopTab()}>Open second player tab</button>
      <p class="hint">Or copy this link into another tab of the same browser:</p>
      <input class="copy" readOnly value={state.coopLink} onClick={(e) => (e.target as HTMLInputElement).select()} />
      <button class="btn" onClick={() => actions.setMenu('pause')}>Back</button>
    </div>
  );
}

const HIT_CLASS = ['', 'hit', 'head', 'kill'] as const;

/** Four arms that spread apart with the weapon's current inaccuracy, plus an X hit marker. */
function Crosshair({ gap, hit }: { gap: number; hit: number }) {
  return (
    <div class={`crosshair2 ${HIT_CLASS[hit] ?? ''}`} style={{ '--gap': `${gap.toFixed(1)}px` }}>
      <i class="t" /><i class="b" /><i class="l" /><i class="r" />
      {hit > 0 && <div class="marker"><i /><i /><i /><i /></div>}
    </div>
  );
}

/** Red edge flash when hit, arrows towards the shooter, and a pulsing vignette at low health. */
function HurtOverlay({ state, hp }: { state: UiState; hp: number }) {
  const t = performance.now();
  const flash = Math.max(0, 1 - (t - state.hurtAt) / 450);
  const low = hp < 35 ? (35 - hp) / 35 : 0;
  return (
    <>
      {(flash > 0 || low > 0) && <div class={`hurt-vignette ${low > 0 ? 'low' : ''}`} style={{ opacity: Math.min(1, flash * 0.8 + low * 0.7) }} />}
      {state.hurtMarks.map((m) => {
        const rel = m.angle - state.cameraYaw;
        const age = (t - m.at) / 1200;
        return <div key={m.id} class="hurt-mark" style={{ transform: `translate(-50%, -50%) rotate(${(-rel * 180) / Math.PI}deg)`, opacity: Math.max(0, 1 - age) }}><i /></div>;
      })}
    </>
  );
}

function KillFeed({ entries }: { entries: UiState['killFeed'] }) {
  if (entries.length === 0) return null;
  return (
    <div class="killfeed">
      {entries.map((k) => (
        <div key={k.id} class={`kf ${k.mine}`}>
          {k.killer && <b>{k.killer}</b>}<span class="w">{k.weapon}</span><b>{k.victim}</b>
        </div>
      ))}
    </div>
  );
}

/** Small card for the shop you are standing at: whose it is, level, loot, and what you can do. */
function NearbyShop({ state }: { state: UiState }) {
  const me = state.snap?.players.find((p) => p.id === state.myId);
  if (!state.snap || !me || !me.alive || me.veh >= 0) return null;
  let best: { shop: NonNullable<UiState['snap']>['shops'][number]; d: number } | null = null;
  for (const sh of state.snap.shops) {
    const lot = MAP.lots.find((l) => l.id === sh.lotId);
    if (!lot) continue;
    const d = Math.hypot(lot.x - me.x, lot.z - me.z);
    if (d < 14 && (!best || d < best.d)) best = { shop: sh, d };
  }
  if (!best) return null;
  const sh = best.shop;
  const mine = sh.owner === state.myId;
  const ally = !mine && sh.ownerDuo === me.duo;
  const lv = shopLevel(sh.level);
  const hint = mine ? 'Stand at your register to collect the vault into your bank.'
    : ally ? "Your partner's shop. Help defend it."
    : sh.cooldown > 0 ? `Just robbed. Robbable again in ${sh.cooldown}s.`
    : 'Stand in the yellow circle at the register to rob it.';
  return (
    <div class={`shop-card ${mine ? 'mine' : ally ? 'ally' : 'enemy'}`}>
      <b>{mine ? 'Your shop' : `${sh.ownerName}'s shop`}{sh.offline ? ' (away)' : ''}</b>
      <span>Lv {sh.level} {BUSINESS_TYPES[sh.business].name} · vault {money(Math.floor(sh.vault))} · security ×{lv.securityMultiplier.toFixed(2)}</span>
      <small>{hint}</small>
    </div>
  );
}
