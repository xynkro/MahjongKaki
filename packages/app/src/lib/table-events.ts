// What just happened at the table, worked out by comparing two looks at the game, and the plain
// words for it. The board turns these into sounds, shouts, flying chips and notices. Comparing
// states (rather than hooking each action) means online frames and resumed games work the same way.
import { type GameState, type InstantPayment, instantPayments } from '@mahjongkaki/game';
import { type BonusTile } from '@mahjongkaki/engine';
import { bonusOwner } from '../components/game/table-layout';
import type { Call } from './sound';

export type TableEvent =
  | { type: 'throw'; seat: number }
  | { type: 'call'; seat: number; call: Call }
  | { type: 'bonus'; seat: number; tile: BonusTile }
  | { type: 'pay'; payment: InstantPayment };

/** A hand nobody has played yet: its opening flowers and payments still need announcing. */
export const isFresh = (s: Pick<GameState, 'turnCount' | 'discardLog' | 'melds'>) => s.turnCount === 0 && s.discardLog.length === 0 && s.melds.every(m => m.length === 0);
/** The same hand before any flower was laid out, to compare a fresh hand against. */
export const beforeFlowers = (s: GameState): GameState => ({ ...s, flowers: [[], [], [], []] });

const payKey = (p: InstantPayment) => `${p.seat}|${p.reason}|${p.from ?? ''}`;

export function tableEvents(prev: GameState, next: GameState): TableEvent[] {
  const out: TableEvent[] = [];
  const last = next.discardLog[next.discardLog.length - 1];
  for (let seat = 0; seat < 4; seat++) {
    next.melds[seat].forEach((m, i) => {
      if (prev.melds[seat][i]?.type !== m.type && (m.type === 'chow' || m.type === 'pung' || m.type === 'kong')) out.push({ type: 'call', seat, call: m.type });
    });
  }
  if (prev.winner === null && next.winner !== null) out.push({ type: 'call', seat: next.winner, call: next.winType === 'zimo' ? 'zimo' : 'hu' });
  for (let seat = 0; seat < 4; seat++) {
    for (const tile of next.flowers[seat].slice(prev.flowers[seat].length)) out.push({ type: 'bonus', seat, tile });
  }
  const before = instantPayments(prev).map(payKey);
  for (const payment of instantPayments(next)) {
    const i = before.indexOf(payKey(payment));
    if (i >= 0) before.splice(i, 1); else out.push({ type: 'pay', payment });
  }
  if (last && next.discardLog.length > prev.discardLog.length) {
    out.push({ type: 'throw', seat: last.player });
  }
  return out;
}

const PREY = { cat: 'rat', rat: 'cat', rooster: 'centipede', centipede: 'rooster' } as const;
const NUMBER = { plum: 1, orchid: 2, chrysanthemum: 3, bamboo_flower: 4, spring: 1, summer: 2, autumn: 3, winter: 4 } as const;

/** "Whose flower is this, and what is it worth to whoever drew it?" */
export function bonusNote(state: GameState, seat: number, b: BonusTile, name: (seat: number) => string): string {
  const hs = state.humanSeat, me = seat === hs, r = state.rules;
  if (b.kind === 'animal') {
    const partner = PREY[b.animal];
    const has = state.flowers[seat].some(x => x.kind === 'animal' && x.animal === partner);
    const more = r.instantFlowerPayments && !has ? ` Get the ${partner} too and everyone pays ${me ? 'you' : 'them'}.` : '';
    return `${me ? 'You' : name(seat)} drew the ${b.animal}: +1 tai.${more}`;
  }
  const owner = bonusOwner(b, state.dealerSeat)!;
  const no = b.kind === 'flower' ? NUMBER[b.flower] : NUMBER[b.season];
  const tile = `${b.kind === 'flower' ? 'blue' : 'red'} ${no}`, other = `${b.kind === 'flower' ? 'red' : 'blue'} ${no}`;
  if (owner === seat) return me ? `Your flower, ${tile}: +1 tai.` : `${name(seat)} drew their own flower, ${tile}: +1 tai.`;
  if (r.anyFlowerScores) return `${me ? 'You' : name(seat)} drew ${tile}: +1 tai.`;
  const has = state.flowers[seat].some(x => x !== b && x.kind !== 'animal' && x.kind !== b.kind && bonusOwner(x, state.dealerSeat) === owner);
  const pays = r.instantFlowerPayments && !has;
  if (me) return `${tile[0].toUpperCase()}${tile.slice(1)} is ${name(owner)}’s flower: no tai for you.${pays ? ` Get ${other} too and they pay you.` : ''}`;
  if (owner === hs) return `${name(seat)} drew your flower, ${tile}: no tai for them.${pays ? ` If they get ${other} too, you pay.` : ''}`;
  return `${name(seat)} drew ${name(owner)}’s flower, ${tile}: no tai.`;
}

/** A flower or animal in a player's collection: what it is, and what it is worth to them. */
export function bonusLabel(state: GameState, seat: number, b: BonusTile, name: (seat: number) => string): { title: string; worth: string; scores: boolean } {
  if (b.kind === 'animal') return { title: `${b.animal[0].toUpperCase()}${b.animal.slice(1)}`, worth: '+1 tai', scores: true };
  const owner = bonusOwner(b, state.dealerSeat)!;
  const scores = owner === seat || state.rules.anyFlowerScores;
  return {
    title: b.kind === 'flower' ? `Blue ${NUMBER[b.flower]}` : `Red ${NUMBER[b.season]}`,
    worth: scores ? '+1 tai' : owner === state.humanSeat ? 'yours, no tai' : `${name(owner)}’s, no tai`,
    scores,
  };
}

/** Who pays whom for an instant payment, in one line. */
export function payNote(p: InstantPayment, hs: number, name: (seat: number) => string, amount: string): string {
  const me = p.seat === hs, who = name(p.seat);
  if (p.from !== undefined) {
    if (me) return `You have ${name(p.from)}’s flower pair. They pay you ${amount}.`;
    return p.from === hs ? `${who} has your flower pair. You pay ${amount}.` : `${who} has ${name(p.from)}’s flower pair, who pays ${amount}.`;
  }
  const what = p.reason === 'Own flower pair' ? (me ? 'Your own flower pair' : 'Own flower pair') : p.reason;
  return me ? `${what}! Everyone pays you ${amount}.` : `${who}: ${what[0].toLowerCase()}${what.slice(1)}. Everyone pays them ${amount}.`;
}
