/** 3-quest side panel (§1.1). SOURCE: PLACEHOLDER quest list modelled on the Roblox quest panel. */
export type QuestKind = 'rob' | 'deposit' | 'kill' | 'upgrade' | 'drive' | 'buyWeapon';

export interface QuestTemplate {
  id: string;
  kind: QuestKind;
  text: string; // `{n}` is replaced with the goal
  goalMin: number;
  goalMax: number;
  rewardPerGoal: number;
  rewardBase: number;
}

export const QUEST_TEMPLATES: readonly QuestTemplate[] = [
  { id: 'rob-shops', kind: 'rob', text: 'Rob {n} shops', goalMin: 1, goalMax: 3, rewardPerGoal: 250, rewardBase: 100 },
  { id: 'deposit-cash', kind: 'deposit', text: 'Deposit ${n} at the bank', goalMin: 500, goalMax: 3000, rewardPerGoal: 0.25, rewardBase: 100 },
  { id: 'kill-enemies', kind: 'kill', text: 'Take down {n} enemies', goalMin: 2, goalMax: 6, rewardPerGoal: 80, rewardBase: 100 },
  { id: 'upgrade-shop', kind: 'upgrade', text: 'Upgrade your shop {n} time', goalMin: 1, goalMax: 1, rewardPerGoal: 400, rewardBase: 100 },
  { id: 'drive', kind: 'drive', text: 'Drive {n} m', goalMin: 500, goalMax: 1500, rewardPerGoal: 0.2, rewardBase: 50 },
];

export const QUEST_RULES = {
  activeQuests: 3,
  /** Quest goals scale up with shop level so rewards stay meaningful. */
  rewardLevelScale: 0.35,
} as const;
