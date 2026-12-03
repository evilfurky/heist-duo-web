import { QUEST_RULES, QUEST_TEMPLATES } from '../../content/quests';
import type { Sim } from '../Sim';
import type { PlayerState, QuestState } from '../types';

export function rollQuest(sim: Sim, p: PlayerState, exclude: string[]): QuestState {
  const options = QUEST_TEMPLATES.filter((t) => !exclude.includes(t.id));
  const t = sim.rng.pick(options.length ? options : QUEST_TEMPLATES);
  const level = sim.shopOf(p)?.level ?? 1;
  const scale = 1 + (level - 1) * QUEST_RULES.rewardLevelScale;
  let goal = sim.rng.int(t.goalMin, t.goalMax);
  if (t.kind === 'deposit') goal = Math.round((goal * scale) / 100) * 100;
  if (t.kind === 'drive') goal = Math.round(goal / 100) * 100;
  const reward = Math.round((t.rewardBase + t.rewardPerGoal * goal) * (t.kind === 'deposit' ? 1 : scale));
  return { templateId: t.id, goal, progress: 0, reward, text: t.text.replace('{n}', goal.toLocaleString('en-US')) };
}

export function rollQuests(sim: Sim, p: PlayerState): QuestState[] {
  const out: QuestState[] = [];
  for (let i = 0; i < QUEST_RULES.activeQuests; i++) out.push(rollQuest(sim, p, out.map((q) => q.templateId)));
  return out;
}

function kindOf(q: QuestState) {
  return QUEST_TEMPLATES.find((t) => t.id === q.templateId)?.kind;
}

function advance(sim: Sim, p: PlayerState, kind: string, amount: number): void {
  for (let i = 0; i < p.quests.length; i++) {
    const q = p.quests[i];
    if (!q || kindOf(q) !== kind) continue;
    q.progress = Math.min(q.goal, q.progress + amount);
    if (q.progress >= q.goal) {
      p.bank += q.reward;
      sim.emit({ type: 'quest', player: p.id, text: q.text, reward: q.reward });
      p.quests[i] = rollQuest(sim, p, p.quests.map((x) => x.templateId));
    }
  }
}

/** Quest progress from this tick's events. */
export function stepQuests(sim: Sim, fromIndex = 0): void {
  for (const e of sim.events.slice(fromIndex)) {
    switch (e.type) {
      case 'robbed': { const p = sim.players.get(e.robber); if (p && e.questCredit) advance(sim, p, 'rob', 1); break; }
      case 'deposit': { const p = sim.players.get(e.player); if (p) advance(sim, p, 'deposit', e.amount); break; }
      case 'kill': { const p = sim.players.get(e.killer); if (p && e.killer !== e.victim) advance(sim, p, 'kill', 1); break; }
      case 'upgrade': { const p = sim.players.get(e.player); if (p) advance(sim, p, 'upgrade', 1); break; }
      default: break;
    }
  }
  for (const p of sim.players.values()) {
    if (p.driveDistance >= 10) {
      const d = Math.floor(p.driveDistance);
      p.driveDistance -= d;
      advance(sim, p, 'drive', d);
    }
  }
}
