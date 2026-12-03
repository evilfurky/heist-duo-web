/** Action-based, remappable input (§12: gamepad / Steam Deck ready). */
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'jump' | 'fire' | 'aim' | 'reload' | 'interact' | 'withdraw'
  | 'business' | 'callCar' | 'slot1' | 'slot2' | 'slot3' | 'slot4' | 'pause' | 'ping';

export const DEFAULT_BINDINGS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], fire: ['Mouse0'], aim: ['Mouse2'], reload: ['KeyR'], interact: ['KeyE'],
  withdraw: ['KeyF'], business: ['KeyB'], callCar: ['KeyC'], slot1: ['Digit1'], slot2: ['Digit2'], slot3: ['Digit3'], slot4: ['Digit4'],
  pause: ['Escape', 'KeyP'], ping: ['KeyQ'],
};

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', sprint: 'Sprint', jump: 'Jump', fire: 'Shoot',
  aim: 'Aim', reload: 'Reload', interact: 'Enter / exit car', withdraw: 'Withdraw at bank', business: 'Business menu', callCar: 'Call your car',
  slot1: 'Weapon 1', slot2: 'Weapon 2', slot3: 'Weapon 3', slot4: 'Weapon 4', pause: 'Menu', ping: 'Ping',
};

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Mouse0') return 'LMB';
  if (code === 'Mouse2') return 'RMB';
  if (code.startsWith('Shift')) return 'Shift';
  if (code === 'Space') return 'Space';
  if (code === 'Escape') return 'Esc';
  return code.replace('Arrow', '');
}
