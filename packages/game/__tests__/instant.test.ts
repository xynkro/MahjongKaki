import { describe, it, expect } from 'vitest';
import { instantPayments, paymentUnits, handNet, createWallTiles, dealInitial, type GameState } from '../src/index.js';
import { DEFAULT_RULES, mergeRules, animal, flower, season, kong, suit, type BonusTile, type Meld } from '@mahjongkaki/engine';

const STAKE = { label: 'Points', base: 1, doubled: 2 };

function state(flowers: BonusTile[][], melds: Meld[][] = [[], [], [], []], rules = DEFAULT_RULES): GameState {
  return {
    hands: [[], [], [], []], melds, flowers, discards: [[], [], [], []],
    dealerSeat: 0, prevailingWind: 'east', winner: null, winType: null,
    lastDiscard: null, lastDraw: null, rules,
  } as unknown as GameState;
}

describe('instant payments', () => {
  it('pays a cat-and-rat bite from all three others, even when nobody wins', () => {
    const s = state([[animal('cat'), animal('rat')], [], [], []]);
    expect(instantPayments(s)).toEqual([{ seat: 0, reason: 'Cat catches rat', units: 2 }]);
    expect(handNet(s, STAKE)).toEqual([6, -2, -2, -2]);
  });

  it('a cat with a centipede is no bite', () => {
    expect(instantPayments(state([[animal('cat'), animal('centipede')], [], [], []]))).toEqual([]);
  });

  it('all four animals pays both bites plus the set', () => {
    const s = state([[], [animal('cat'), animal('rat'), animal('rooster'), animal('centipede')], [], []]);
    expect(instantPayments(s).map(p => p.units)).toEqual([2, 2, 4]);
    expect(handNet(s, STAKE)).toEqual([-8, 24, -8, -8]);
  });

  it('your own flower pair: everyone pays; someone else’s pair: only they pay', () => {
    const own = state([[], [flower('orchid'), season('summer')], [], []]); // South is seat 1 with dealer 0
    expect(instantPayments(own)).toEqual([{ seat: 1, reason: 'Own flower pair', units: 2 }]);
    expect(handNet(own, STAKE)).toEqual([-2, 6, -2, -2]);
    const theirs = state([[flower('orchid'), season('summer')], [], [], []]);
    expect(instantPayments(theirs)).toEqual([{ seat: 0, reason: 'Flower pair', units: 2, from: 1 }]);
    expect(handNet(theirs, STAKE)).toEqual([2, -2, 0, 0]);
  });

  it('the owner of a flower moves with the dealer', () => {
    const s = { ...state([[flower('orchid'), season('summer')], [], [], []]), dealerSeat: 3 } as GameState;
    expect(instantPayments(s)).toEqual([{ seat: 0, reason: 'Own flower pair', units: 2 }]);
  });

  it('a pair in the hand as dealt pays double; finished by a replacement or a later draw, single', () => {
    const s = state([[animal('cat'), animal('rat')], [], [], []]);
    expect(instantPayments({ ...s, openingBonus: [2, 0, 0, 0] })[0].units).toBe(4);
    expect(instantPayments({ ...s, openingBonus: [1, 0, 0, 0] })[0].units).toBe(2);
  });

  it('every payment balances to zero, even with all eight flowers and four animals in one hand', () => {
    const all = [flower('plum'), flower('orchid'), flower('chrysanthemum'), flower('bamboo_flower'), season('spring'),
      season('summer'), season('autumn'), season('winter'), animal('cat'), animal('rat'), animal('rooster'), animal('centipede')];
    const s = state([[], [], all, []]);
    expect(instantPayments(s)).toHaveLength(9); // 2 bites, 4 flower pairs, 3 full sets
    for (const p of instantPayments(s)) expect(paymentUnits(p).reduce((a, b) => a + b)).toBe(0);
  });

  it('the deal marks which flowers were there before any replacement', () => {
    const wall = createWallTiles();
    const bonus = wall.filter(t => t.isBonus), plain = wall.filter(t => !t.isBonus);
    // Dealer's first tile is a flower, and so is the first spare at the back, which replaces it.
    const spares = plain.slice(131);
    const d = dealInitial([bonus[0], ...plain.slice(0, 131), bonus[1], ...spares, ...bonus.slice(2)], 0);
    expect(d.hands[0].bonusTiles).toHaveLength(2);
    expect(d.hands[0].opening).toBe(1);
  });

  it('pays kongs: exposed 2, concealed 4', () => {
    const s = state([[], [], [], []], [[kong(suit('dot', 5), true)], [kong(suit('bamboo', 2), false)], [], []]);
    expect(instantPayments(s).map(p => [p.seat, p.units])).toEqual([[0, 2], [1, 4]]);
  });

  it('respects the house-rule switches', () => {
    const off = mergeRules({ instantFlowerPayments: false, instantKongPayments: false });
    const s = state([[animal('cat'), animal('rat')], [], [], []], [[kong(suit('dot', 5), true)], [], [], []], off);
    expect(instantPayments(s)).toEqual([]);
  });
});
