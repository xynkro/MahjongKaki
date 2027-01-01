import { describe, it, expect } from 'vitest';
import { applyAction, createGame, type GameState } from '@mahjongkaki/game';
import { animal, flower, season, pung, suit } from '@mahjongkaki/engine';
import { ALL_PROFILES, aiDecide } from '@mahjongkaki/ai';
import { beforeFlowers, bonusNote, payNote, tableEvents } from '../src/lib/table-events';
import { CAM_DIST, LONG, TILT, layoutTable, toScreen, type Piece, type View } from '../src/components/game/table-layout';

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
  const at = toScreen(v, p), k = CAM_DIST / (CAM_DIST - p.z * Math.sin(TILT));
  const w = p.s * k, h = p.s * LONG * Math.cos(TILT) * k;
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
