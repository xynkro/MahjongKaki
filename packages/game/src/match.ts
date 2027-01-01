import { type StakeConfig, type Wind, type BonusTile, type AnimalName, WINDS, calculatePayout, FLOWER_WIND_MAP, SEASON_WIND_MAP } from '@mahjongkaki/engine';
import type { GameState } from './game-state.js';
import { scoreWinForSeat, seatWindForSeat } from './score.js';

export type SeatTotals = [number, number, number, number];

export interface MatchProgress {
  dealerSeat: number;
  prevailingWind: Wind;
  handNo: number;        // 1-based
  dealerStreak: number;  // consecutive dealer holds
  totals: SeatTotals;    // cumulative delta per seat
}

/** A payment made the moment something is collected (Singapore "instant payments"), in units of the
 *  stake's base. `from` = the one seat that pays; without it each of the three others pays `units` × base. */
export interface InstantPayment { seat: number; reason: string; units: number; from?: number }

// App defaults; tables vary, and the lesson says so. An exposed kong, a bite or a flower pair is
// 2 units; a concealed kong, a full set of four, or a pair already in the hand as dealt is 4.
const UNIT = { pair: 2, openingPair: 4, set: 4, exposedKong: 2, concealedKong: 4 } as const;

/** What each other player pays or receives for one payment (seat-indexed, in units). */
export function paymentUnits(p: InstantPayment): SeatTotals {
  return [0, 1, 2, 3].map(i =>
    i === p.seat ? p.units * (p.from === undefined ? 3 : 1)
    : p.from === undefined || p.from === i ? -p.units : 0) as SeatTotals;
}

/** Every instant payment earned so far in this hand, worked out from the bonus tiles and kongs on the
 *  table. Bonus tiles never leave a player and the game has no kong robbing, so this only ever grows:
 *  compare it with the last look to find a new payment. Paid whether or not anyone wins. */
export function instantPayments(state: GameState): InstantPayment[] {
  const out: InstantPayment[] = [];
  const r = state.rules;
  for (let seat = 0; seat < 4; seat++) {
    const bonus = state.flowers[seat] ?? [];
    if (r.instantFlowerPayments) {
      const opening = state.openingBonus?.[seat] ?? 0;
      const at = (f: (b: BonusTile) => boolean) => bonus.findIndex(f);
      const pair = (a: number, b: number, reason: string, from?: number) => {
        if (a < 0 || b < 0) return;
        out.push({ seat, reason, units: Math.max(a, b) < opening ? UNIT.openingPair : UNIT.pair, ...(from === undefined ? {} : { from }) });
      };
      if (r.animalsEnabled) {
        const animal = (n: AnimalName) => at(b => b.kind === 'animal' && b.animal === n);
        pair(animal('cat'), animal('rat'), 'Cat catches rat');
        pair(animal('rooster'), animal('centipede'), 'Rooster catches centipede');
        if (bonus.filter(b => b.kind === 'animal').length === 4) out.push({ seat, reason: 'All four animals', units: UNIT.set });
      }
      // The red and blue flower with the same number: your own pair, everyone pays; someone else's, they pay.
      for (let owner = 0; owner < 4; owner++) {
        const wind = seatWindForSeat(owner, state.dealerSeat);
        pair(
          at(b => b.kind === 'flower' && FLOWER_WIND_MAP[b.flower] === wind),
          at(b => b.kind === 'season' && SEASON_WIND_MAP[b.season] === wind),
          owner === seat ? 'Own flower pair' : 'Flower pair',
          owner === seat ? undefined : owner,
        );
      }
      if (bonus.filter(b => b.kind === 'flower').length === 4) out.push({ seat, reason: 'All four blue flowers', units: UNIT.set });
      if (bonus.filter(b => b.kind === 'season').length === 4) out.push({ seat, reason: 'All four red flowers', units: UNIT.set });
    }
    if (r.instantKongPayments) {
      for (const m of state.melds[seat] ?? []) {
        if (m.type !== 'kong') continue;
        out.push(m.exposed
          ? { seat, reason: 'Kong', units: UNIT.exposedKong }
          : { seat, reason: 'Concealed kong', units: UNIT.concealedKong });
      }
    }
  }
  return out;
}

// What each seat won or lost on a finished hand: the win payout (none on a draw or an invalid win)
// plus every instant payment.
export function handNet(state: GameState, stake: StakeConfig): SeatTotals {
  const deltas: SeatTotals = [0, 0, 0, 0];
  for (const p of instantPayments(state)) {
    paymentUnits(p).forEach((u, i) => { deltas[i] += u * stake.base; });
  }
  if (state.winner === null) return deltas;
  const scoring = scoreWinForSeat(state, state.winner);
  if (!scoring || !scoring.isValid) return deltas;
  const names: [string, string, string, string] = ['0', '1', '2', '3'];
  const shooterIndex =
    state.winType === 'discard' && state.lastDiscard ? state.lastDiscard.player : undefined;
  const payout = calculatePayout({
    scoring, stake, winnerIndex: state.winner, shooterIndex, playerNames: names,
    rules: state.rules,
  });
  for (let i = 0; i < 4; i++) deltas[i] += payout.netPerPlayer[String(i)] ?? 0;
  return deltas;
}

// Advance dealer + prevailing wind after a hand (SG: dealer keeps on win/draw, else rotates;
// prevailing wind advances when the dealer button completes a full cycle back to seat 0).
export function advanceProgress<T extends MatchProgress>(m: T, deltas: SeatTotals, winner: number | null): T {
  const totals = m.totals.map((t, i) => t + deltas[i]) as SeatTotals;
  const dealerStays = winner === null || winner === m.dealerSeat;

  if (dealerStays) {
    return { ...m, totals, dealerStreak: m.dealerStreak + 1, handNo: m.handNo + 1 };
  }
  const dealerSeat = (m.dealerSeat + 1) % 4;
  let prevailingWind = m.prevailingWind;
  if (dealerSeat === 0) {
    prevailingWind = WINDS[(WINDS.indexOf(m.prevailingWind) + 1) % 4];
  }
  return { ...m, totals, dealerSeat, prevailingWind, dealerStreak: 0, handNo: m.handNo + 1 };
}
