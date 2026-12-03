import { Sim } from '../../src/sim/Sim';
import { BTN, EMPTY_INPUT, type InputFrame, type PlayerState } from '../../src/sim/types';

export function makeSim(bots = false): Sim {
  return new Sim({ seed: 7, bots });
}

export function place(p: PlayerState, x: number, z: number): void {
  p.x = p.px = x; p.z = p.pz = z; p.y = p.py = 0; p.vx = p.vy = p.vz = 0;
}

export function hold(sim: Sim, p: PlayerState, f: Partial<InputFrame>): void {
  sim.setInput(p.id, { ...EMPTY_INPUT, seq: (sim.inputs.get(p.id)?.seq ?? 0) + 1, ...f });
}

export function run(sim: Sim, seconds: number, each?: () => void): void {
  const n = Math.round(seconds / sim.dt);
  for (let i = 0; i < n; i++) { each?.(); sim.step(); }
}

export { BTN };
