// What the host chooses for a room: house rules, stakes and how strong the AI is. It arrives from a
// phone and is stored and scored with, so every field is checked here and nothing unknown gets in.
import { DEFAULT_RULES, STAKE_PRESETS, type RulesConfig } from '@mahjongkaki/engine';
import { ALL_PROFILES } from '@mahjongkaki/ai';
import type { Table } from './table.js';

export interface RoomSetup {
  rules: RulesConfig;
  /** Index into STAKE_PRESETS, or -1 for points. Only a label: the room always scores in points,
   *  and phones multiply by the stake to show it as pretend money. */
  stakeIndex: number;
  difficulty: Table['difficulty'];
}

const bool = (v: unknown) => typeof v === 'boolean';
const int = (min: number, max: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const VALID: Record<keyof RulesConfig, (v: unknown) => boolean> = {
  taiCap: v => v === null || int(1, 20)(v),
  zimoAsTai: bool,
  shooterMode: v => v === 'standard' || v === 'halfShooter' || v === 'shooterPaysAll',
  concealedHandTai: int(0, 5),
  anyFlowerScores: bool,
  noFlowerBonus: bool,
  pingWuTai: int(0, 10),
  instantKongPayments: bool,
  instantFlowerPayments: bool,
  dealerDouble: bool,
  limitHandsExceedCap: bool,
  minTai: int(0, 10),
  animalsEnabled: bool,
};

/** `given` over `base`, field by field; anything missing or invalid keeps the base value. */
export function cleanSetup(given: unknown, base: RoomSetup = { rules: DEFAULT_RULES, stakeIndex: -1, difficulty: 'medium' }): RoomSetup {
  const g = (given ?? {}) as Partial<Record<keyof RoomSetup, unknown>>;
  const r = (g.rules ?? {}) as Record<string, unknown>;
  const rules: Record<string, unknown> = { ...base.rules };
  for (const [k, ok] of Object.entries(VALID)) if (Object.hasOwn(r, k) && ok(r[k])) rules[k] = r[k];
  return {
    rules: rules as unknown as RulesConfig,
    stakeIndex: int(-1, STAKE_PRESETS.length - 1)(g.stakeIndex) ? g.stakeIndex as number : base.stakeIndex,
    difficulty: ALL_PROFILES.find(p => p.difficulty === g.difficulty)?.difficulty ?? base.difficulty,
  };
}

export const setupOf = (t: Table): RoomSetup => ({ rules: t.rules, stakeIndex: t.stakeIndex ?? -1, difficulty: t.difficulty });

/** The host changes the room before the first deal. null = not theirs to change, or too late. */
export function configure(table: Table, uid: string, given: unknown): Table | null {
  if (table.hostUid !== uid || table.stage !== 'lobby') return null;
  return { ...table, ...cleanSetup(given, setupOf(table)) };
}
