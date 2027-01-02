import { describe, it, expect } from 'vitest';
import { applyAction, createGame, type GameState } from '@mahjongkaki/game';
import { animal, flower, season, pung, suit } from '@mahjongkaki/engine';
import { ALL_PROFILES, aiDecide } from '@mahjongkaki/ai';
import { beforeFlowers, bonusNote, payNote, tableEvents } from '../src/lib/table-events';
import { wallLayout } from '../src/components/game/Wall';
import { CAM_DIST, LONG, TILT, firstRow, layoutTable, onScreen, toScreen, type Piece, type View } from '../src/components/game/table-layout';

const names = ['You', 'Uncle Hock', 'Auntie Lan', 'Ah Tan'];
const name = (s: number) => names[s];
const bare = (): GameState => beforeFlowers(createGame(0, 0));

describe('table events', () => {
  it('announces a flower once, and the payment the moment the pair is complete', () => {
    const a = bare();
    const b = { ...a, flowers: [[flower('orchid')], [], [], []] };
    const c = { ...a, flowers: [[flower('orchid'), season('summer')], [], [], []] };
    expect(tableEvents(a, b)).toEqual([{ type: 'bonus', seat: 0, tile: flower('orchid') }]);
    expect(tableEvents(b, c).map(e => e.type)).toEqual(['bonus', 'pay']);
    expect(tableEvents(c, { ...c })).toEqual([]); // a repeat, a resume or a reconnect says nothing again
  });

  it('online, a fresh copy of the same table is silent even after someone draws', () => {
    const a = { ...bare(), discardLog: [{ player: 1, tile: 4 }] };
    const b = { ...(JSON.parse(JSON.stringify(a)) as GameState), turnCount: a.turnCount + 1 };
    expect(tableEvents(a, b)).toEqual([]);
  });

  it('a pung that grows into a kong is called as a kong', () => {
    const a = { ...bare(), melds: [[pung(suit('dot', 5), true)], [], [], []] } as GameState;
    const b = { ...a, melds: [[{ ...a.melds[0][0], type: 'kong' as const }], [], [], []] };
    expect(tableEvents(a, b).filter(e => e.type === 'call')).toEqual([{ type: 'call', seat: 0, call: 'kong' }]);
  });

  it('says whose flower it is', () => {
    const s = bare(); // you are East, dealer
    expect(bonusNote(s, 0, flower('plum'), name)).toBe('Your flower, blue 1: +1 tai.');
    expect(bonusNote(s, 0, season('summer'), name)).toContain('Uncle Hock’s flower: no tai for you. Get blue 2 too and they pay you.');
    expect(bonusNote(s, 2, flower('plum'), name)).toContain('Auntie Lan drew your flower');
    expect(bonusNote(s, 0, animal('cat'), name)).toContain('Get the rat too and everyone pays you.');
    expect(payNote({ seat: 2, reason: 'Flower pair', units: 2, from: 0 }, 0, name, '20¢')).toBe('Auntie Lan has your flower pair. You pay 20¢.');
  });
});

it('splits an upright hand between suits, never more than seven to a row', () => {
  expect(firstRow([0, 1, 2, 9, 10, 11, 18, 19, 20, 20])).toBe(6);
  expect(firstRow([0, 1, 2, 3, 4, 5, 6, 7, 8, 8])).toBe(5);
  expect(firstRow([0, 1, 2, 3, 4, 5, 6, 27])).toBe(4);
  for (let n = 8; n <= 14; n++) { const f = firstRow(Array.from({ length: n }, (_, i) => i * 2)); expect(f).toBeLessThanOrEqual(7); expect(n - f).toBeLessThanOrEqual(f); }
});

it('lifts your sets and flowers clear of the call bar, and everything makes room when it is crowded', () => {
  const v: View = { w: 375, h: 492, compact: true, padL: 0, padR: 0 };
  const at = (g: GameState, raise: number) => layoutTable(g, v, { dice: { a: 3, b: 4 }, handCount: () => 13, lastIdx: -1, raise }).pieces;
  const early = { ...bare(), flowers: [[flower('plum')], [], [], []] } as GameState;
  const crowded = { ...early, discardLog: Array.from({ length: 80 }, (_, i) => ({ player: i % 4, tile: i % 34 })) } as GameState;
  for (const g of [early, crowded]) {
    const all = at(g, 78).filter(p => p.face !== undefined).map(p => ({ key: p.key, ...box(v, p) }));
    const mine = all.find(p => p.key === 'f0-0')!;
    expect(mine.y1).toBeLessThan(v.h - 76);
    for (const b of all) if (b !== mine) expect(Math.min(mine.x1, b.x1) - Math.max(mine.x0, b.x0) > 2 && Math.min(mine.y1, b.y1) - Math.max(mine.y0, b.y0) > 2, b.key).toBe(false);
  }
});

/** Play a hand with the AI until late on, so there are plenty of throws and sets on the table. */
function lateGame(throws: number): GameState {
  for (;;) {
    let s = createGame(0, 0);
    for (let guard = 0; guard < 500 && s.phase !== 'finished'; guard++) {
      if (s.phase === 'discard' && s.discardLog.length >= throws) return s;
      if (s.phase === 'draw') s = applyAction(s, { type: 'auto_draw' });
      else if (s.phase === 'claim') s = applyAction(s, { type: 'skip_claim' });
      else { const a = aiDecide(s, s.currentPlayer, ALL_PROFILES[0]); if (a.type === 'claim') break; s = applyAction(s, a); }
    }
  }
}

const box = (v: View, p: Piece) => {
  const at = toScreen(v, p), k = CAM_DIST / (CAM_DIST - p.z * Math.sin(TILT)), across = Math.abs(Math.sin(p.ry)) > 0.5;
  const w = p.s * (across ? LONG : 1) * k, h = p.s * (across ? 1 : LONG) * Math.cos(TILT) * k;
  return { x0: at.x - w / 2, x1: at.x + w / 2, y0: at.y - h / 2, y1: at.y + h / 2 };
};

describe.each([
  ['sideways iPhone', { w: 844, h: 278, compact: false, padL: 47, padR: 47 }, 24],
  ['small sideways phone', { w: 667, h: 263, compact: false, padL: 0, padR: 0 }, 21],
  ['upright iPhone', { w: 375, h: 380, compact: true, padL: 0, padR: 0 }, 18],
] as [string, View, number][])('table layout, %s', (_, v, minThrow) => {
  const game = lateGame(64);
  const full = { ...game, flowers: [[flower('plum'), season('spring'), animal('cat')], [flower('orchid'), flower('bamboo_flower')], [season('winter')], [animal('rat'), season('summer')]] };
  const { pieces, throwWidth } = layoutTable(full, v, { dice: { a: 3, b: 4 }, handCount: s => full.hands[s].length, lastIdx: -1 });
  const faces = pieces.filter(p => p.face !== undefined);

  it('keeps thrown tiles readable, even late in a hand', () => {
    expect(throwWidth).toBeGreaterThanOrEqual(minThrow);
  });

  it('puts the wind marker at the first dealer and the disc at the dealer, clear of every tile', () => {
    for (const dealerSeat of [0, 1, 2, 3]) for (const humanSeat of [0, 1, 2, 3]) {
      const g = { ...full, dealerSeat, humanSeat, prevailingWind: 'south' as const };
      const t = layoutTable(g, v, { dice: { a: 3, b: 4 }, handCount: s => full.hands[s].length, lastIdx: -1 });
      expect(t.markers.map(m => [m.kind, m.seat, m.wind]).sort()).toEqual([['dealer', dealerSeat, 'south'], ['wind', 0, 'south']]);
      const boxes = t.markers.map(m => { const at = toScreen(v, { x: m.x, y: 0, z: m.z }), r = m.s / 2; return { x0: at.x - r, x1: at.x + r, y0: at.y - r * 0.9, y1: at.y + r * 0.9 }; });
      for (const b of boxes) {
        expect(b.x0).toBeGreaterThan(0); expect(b.x1).toBeLessThan(v.w); expect(b.y0).toBeGreaterThan(0); expect(b.y1).toBeLessThan(v.h + 1);
        for (const p of t.pieces) {
          if (p.key[0] === 'h') continue;
          const o = box(v, p);
          expect(Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0) > 2 && Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0) > 2, `${p.key} dealer ${dealerSeat} you ${humanSeat}`).toBe(false);
        }
      }
    }
  });

  it('keeps every face on screen and off the other faces', () => {
    const boxes = faces.map(p => ({ key: p.key, ...box(v, p) }));
    for (const b of boxes) {
      expect(b.x0, b.key).toBeGreaterThan(-1); expect(b.x1, b.key).toBeLessThan(v.w + 1);
      expect(b.y0, b.key).toBeGreaterThan(-1); expect(b.y1, b.key).toBeLessThan(v.h + 3);
    }
    for (const a of boxes) for (const b of boxes) {
      if (a.key >= b.key || /^m\d-\d-3$/.test(b.key)) continue; // a kong's fourth tile rides on top of its set
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      expect(ox > 2 && oy > 2, `${a.key} over ${b.key}`).toBe(false);
    }
  });
});

it('a throw stays where it landed as the walls are pushed apart, until the one change of size', () => {
  for (const v of [{ w: 844, h: 278, compact: false, padL: 47, padR: 47 }, { w: 390, h: 492, compact: true, padL: 0, padR: 0 }] as View[]) {
    const at = (n: number) => layoutTable({ ...bare(), discardLog: Array.from({ length: n }, (_, i) => ({ player: i % 4, tile: i % 34 })) } as GameState, v, { dice: { a: 3, b: 4 }, handCount: () => 13, lastIdx: -1 });
    const spots = (n: number, upTo: number) => at(n).pieces.filter(p => p.key[0] === 'd').slice(0, upTo).map(p => [Math.round(p.x) + 0, Math.round(p.z) + 0]);
    for (const [from, to] of [[1, 27], [28, 66], [67, 80]]) for (let n = from; n < to; n++) expect(spots(n + 1, n), `${v.w}: throw ${n + 1}`).toEqual(spots(n, n));
    expect(at(10).throwWidth).toBeGreaterThan(at(40).throwWidth);
  }
});

it('the walls ring the throws, and never touch them', () => {
  for (const v of [{ w: 844, h: 278, compact: false, padL: 47, padR: 47 }, { w: 667, h: 263, compact: false, padL: 0, padR: 0 }, { w: 390, h: 492, compact: true, padL: 0, padR: 0 }] as View[]) for (const n of [0, 20, 27, 28, 45, 60, 70]) {
    const g = { ...bare(), discardLog: Array.from({ length: n }, (_, i) => ({ player: i % 4, tile: i % 34 })) } as GameState;
    const { pieces } = layoutTable(g, v, { dice: { a: 3, b: 4 }, handCount: () => 13, lastIdx: -1 });
    const half = (p: Piece) => (Math.abs(Math.sin(p.ry)) > 0.5 ? { x: (p.s * LONG) / 2, z: p.s / 2 } : { x: p.s / 2, z: (p.s * LONG) / 2 });
    for (const w of pieces.filter(p => p.key[0] === 'w')) for (const d of pieces.filter(p => /^[dmf]/.test(p.key))) {
      const a = half(w), b = half(d);
      expect(Math.abs(w.x - d.x) < a.x + b.x - 1 && Math.abs(w.z - d.z) < a.z + b.z - 1, `${v.w}x${v.h}, ${n} thrown: ${w.key} on ${d.key}`).toBe(false);
    }
    const low = pieces.filter(p => /^w.*-0$/.test(p.key));
    for (const w of low) for (const u of low) if (w.key < u.key) {
      const a = half(w), b = half(u);
      expect(Math.abs(w.x - u.x) < a.x + b.x - 1 && Math.abs(w.z - u.z) < a.z + b.z - 1, `${v.w}x${v.h}, ${n} thrown: ${w.key} on ${u.key}`).toBe(false);
    }
  }
});

it('claiming a throw does not change the size of the others', () => {
  const v: View = { w: 844, h: 278, compact: false, padL: 47, padR: 47 };
  const at = (n: number, sets: number) => layoutTable({ ...bare(), melds: [Array.from({ length: sets }, () => ({ type: 'pung', tiles: [] })), [], [], []], discardLog: Array.from({ length: n }, (_, i) => ({ player: i % 4, tile: i % 34 })) } as unknown as GameState, v, { dice: { a: 3, b: 4 }, handCount: () => 13, lastIdx: -1 });
  expect(at(27, 1).throwWidth).toBe(at(28, 0).throwWidth);
});

it('a kong replacement is drawn from the other end of the wall', () => {
  const at = (fromBack: boolean) => wallLayout(bare(), { a: 3, b: 4 }, 53, 2, fromBack);
  const { brk, len, left, next } = at(true);
  expect(next).toBe((brk - 2 + len) % len);
  expect(left[next]).toBe(2);
  expect(at(false).next).toBe((brk + 26) % len);
});

it('your sets never rise into the wall to clear the call bar', () => {
  const v: View = { w: 375, h: 380, compact: true, padL: 0, padR: 0 };
  const g = { ...bare(), flowers: [[{ kind: 'animal', animal: 'cat' }], [], [], []], discardLog: Array.from({ length: 10 }, (_, i) => ({ player: i % 4, tile: i })) } as unknown as GameState;
  const { pieces } = layoutTable(g, v, { dice: { a: 1, b: 2 }, handCount: () => 13, lastIdx: -1, raise: 85 });
  const f = pieces.find(p => p.key.startsWith('f0'))!;
  for (const w of pieces.filter(p => p.key[0] === 'w')) expect(Math.abs(w.x - f.x) < (w.s + f.s) / 2 - 1 && Math.abs(w.z - f.z) < ((w.s + f.s) / 2) * LONG - 1 && Math.abs(Math.sin(w.ry)) < 0.5, w.key).toBe(false);
});

it('the next tile to draw stands out without covering a tile you need to read', () => {
  const views: View[] = [{ w: 390, h: 492, compact: true, padL: 0, padR: 0 }, { w: 375, h: 380, compact: true, padL: 0, padR: 0 }, { w: 844, h: 278, compact: false, padL: 47, padR: 47 }, { w: 667, h: 263, compact: false, padL: 0, padR: 0 }];
  const sizes: number[] = [];
  for (const v of views) for (const n of [0, 24, 50, 70]) for (const a of [1, 3, 6]) for (const fromBack of [false, true]) {
    const g = { ...bare(), flowers: [[flower('plum'), animal('cat')], [flower('orchid')], [season('winter')], [animal('rat')]], discardLog: Array.from({ length: n }, (_, i) => ({ player: i % 4, tile: i % 34 })) } as GameState;
    const t = layoutTable(g, v, { dice: { a, b: 4 }, front: 53 + n, back: 3, fromBack, glowNext: true, handCount: () => 13, lastIdx: n - 1 });
    const big = t.pieces.filter(p => p.key[0] === 'w').sort((x, y) => y.s - x.s)[0];
    sizes.push(big.s);
    if (big.s < 15) continue; // squeezed back to the size of the wall
    const b = onScreen(v, big);
    expect(Math.hypot(b.x - t.next.x, b.y - t.next.y)).toBeLessThan(0.01);
    for (const p of t.pieces) if (p.face !== undefined) {
      const o = onScreen(v, p);
      expect(Math.abs(b.x - o.x) < (b.w + o.w) / 2 - 1.5 && Math.abs(b.y - o.y) < (b.h + o.h) / 2 - 1.5, `${v.w}x${v.h} ${n} ${p.key}`).toBe(false);
    }
  }
  expect(sizes.filter(x => x > 20).length).toBeGreaterThan(sizes.length * 0.7); // big nearly always
});

it('the line starts at whoever threw and ends at their tile', () => {
  const v: View = { w: 390, h: 492, compact: true, padL: 0, padR: 0 };
  const at = (player: number, lastIdx = 0) => layoutTable({ ...bare(), discardLog: [{ player, tile: 3 }] } as GameState, v, { dice: { a: 3, b: 4 }, handCount: () => 13, lastIdx }).thrown;
  expect([1, 2, 3].map(p => at(p)!.side)).toEqual(['right', 'top', 'left']);
  expect(at(3)!.from.x).toBeLessThan(20); expect(at(1)!.from.x).toBeGreaterThan(370); expect(at(2)!.from.y).toBeLessThan(60);
  expect(at(3, -1)).toBeUndefined(); // somebody took it
});

it('side players lay their sets in front of their own hand, facing them, and keep them readable', () => {
  const g = { ...bare(), melds: [[], ...[1, 2, 3].map(() => [pung(suit('dot', 5), true), pung(suit('bamboo', 2), true), pung(suit('character', 9), true)])], flowers: [[], [flower('plum'), animal('cat')], [], [flower('orchid'), animal('rat')]] } as unknown as GameState;
  for (const v of [{ w: 390, h: 492, compact: true, padL: 0, padR: 0 }, { w: 844, h: 278, compact: false, padL: 47, padR: 47 }] as View[]) {
    const { pieces } = layoutTable(g, v, { dice: { a: 3, b: 4 }, handCount: () => 4, lastIdx: -1 });
    for (const [seat, turn] of [[3, -1], [1, 1]]) {
      const mine = pieces.filter(p => p.key.startsWith(`m${seat}`)), hand = pieces.find(p => p.key.startsWith(`h${seat}`))!;
      expect(new Set(mine.map(p => p.x)).size).toBeLessThanOrEqual(v.compact ? 1 : 2); // one line, or two on a sideways phone
      for (const p of mine) { expect(p.ry).toBeCloseTo((turn * Math.PI) / 2); expect(Math.abs(p.x)).toBeLessThan(Math.abs(hand.x)); expect(p.s).toBeGreaterThan(18); }
      expect(Math.sign(mine[1].z - mine[0].z)).toBe(-turn); // their left to their right
    }
  }
});

it('a very short sideways screen still lays the side sets out on the table', () => {
  const sets = [pung(suit('dot', 5), true), pung(suit('bamboo', 2), true), pung(suit('character', 9), true)];
  for (const h of [164, 170, 208, 240]) for (const mine of [[], sets]) {
    const v: View = { w: 568, h, compact: false, padL: 0, padR: 0 };
    const g = { ...bare(), humanSeat: 1, melds: [mine, [], [], []] } as unknown as GameState; // the seat on your left holds both markers
    const { pieces } = layoutTable(g, v, { dice: { a: 3, b: 4 }, handCount: () => 4, lastIdx: -1 });
    for (const p of pieces.filter(x => x.key.startsWith('m0'))) expect(box(v, p).y0, `${h} ${p.key}`).toBeGreaterThan(30);
  }
});
