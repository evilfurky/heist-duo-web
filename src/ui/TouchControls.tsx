import { useRef, useState } from 'preact/hooks';
import type { Action } from '../input/actions';
import type { UiActions } from './Hud';

/** Mobile controls (shown from SDK system info, not touch detection, §2). */
export function TouchControls({ actions, inVehicle }: { actions: UiActions; inVehicle: boolean }) {
  const [stick, setStick] = useState<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const stickId = useRef<number | null>(null);
  const lookId = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });
  const R = 56;

  const onStickStart = (e: TouchEvent) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    if (!t) return;
    stickId.current = t.identifier;
    setStick({ x: 0, y: 0, ox: t.clientX, oy: t.clientY });
  };
  const onStickMove = (e: TouchEvent) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== stickId.current || !stick) continue;
      let dx = t.clientX - stick.ox, dy = t.clientY - stick.oy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
      setStick({ ...stick, x: dx, y: dy });
      actions.touchMove(dx / R, dy / R);
      actions.touchHold('sprint', l > R * 0.95 && !inVehicle);
    }
  };
  const onStickEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== stickId.current) continue;
      stickId.current = null;
      setStick(null);
      actions.touchMove(0, 0);
      actions.touchHold('sprint', false);
    }
  };
  const onLookStart = (e: TouchEvent) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    if (!t || lookId.current !== null) return;
    lookId.current = t.identifier;
    lookLast.current = { x: t.clientX, y: t.clientY };
  };
  const onLookMove = (e: TouchEvent) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== lookId.current) continue;
      actions.touchLook(t.clientX - lookLast.current.x, t.clientY - lookLast.current.y);
      lookLast.current = { x: t.clientX, y: t.clientY };
    }
  };
  const onLookEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) if (t.identifier === lookId.current) lookId.current = null;
  };

  const hold = (a: Action, label: string, cls = '') => (
    <button class={`tbtn ${cls}`} onTouchStart={(e) => { e.preventDefault(); actions.touchHold(a, true); actions.touchPress(a); }} onTouchEnd={(e) => { e.preventDefault(); actions.touchHold(a, false); }}>{label}</button>
  );
  const tap = (a: Action, label: string, cls = '') => (
    <button class={`tbtn ${cls}`} onTouchStart={(e) => { e.preventDefault(); actions.touchPress(a); }}>{label}</button>
  );

  return (
    <div class="touch">
      <div class="look-zone" onTouchStart={onLookStart} onTouchMove={onLookMove} onTouchEnd={onLookEnd} onTouchCancel={onLookEnd} />
      <div class="stick-zone" onTouchStart={onStickStart} onTouchMove={onStickMove} onTouchEnd={onStickEnd} onTouchCancel={onStickEnd}>
        {stick && <div class="stick" style={{ left: `${stick.ox}px`, top: `${stick.oy}px` }}><div class="knob" style={{ transform: `translate(${stick.x}px, ${stick.y}px)` }} /></div>}
      </div>
      <div class="tbuttons">
        {hold('fire', '🔫', 'fire')}
        {inVehicle ? hold('jump', 'DRIFT', 'jump') : tap('jump', '⤒', 'jump')}
        {tap('interact', inVehicle ? 'EXIT' : 'CAR', 'interact')}
        {tap('reload', 'R', 'reload')}
        {tap('withdraw', '$', 'withdraw')}
        {tap('business', 'B', 'business')}
      </div>
    </div>
  );
}
