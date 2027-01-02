import { describe, it, expect } from 'vitest';
import { openingDraw, turnDraw } from '../src/lib/draws';

const hand = Array.from({ length: 14 }, (_, i) => i);

describe('drawing your own replacements', () => {
  it('three dealt flowers take three draws, one tile each', () => {
    const at = [0, 1, 2, 3].map(t => openingDraw(hand, 3, 3, t));
    expect(at.map(a => a.tiles.length)).toEqual([11, 12, 13, 14]);
    expect(at.map(a => a.left)).toEqual([3, 2, 1, 0]);
    expect(at.every(a => a.faceUp === 3)).toBe(true);
    expect(at[3].tiles).toEqual(hand);
  });
  it('a replacement that is a flower goes face up and costs another draw', () => {
    const at = [0, 1, 2, 3].map(t => openingDraw(hand, 2, 3, t));
    expect(at.map(a => a.faceUp)).toEqual([2, 3, 3, 3]);
    expect(at.map(a => a.tiles.length)).toEqual([12, 12, 13, 14]);
  });
  it('a turn starts at the front, and goes to the back after a flower or a kong', () => {
    expect([0, 1, 2].map(t => turnDraw(false, 2, t))).toEqual([
      { fromBack: false, frontLeft: 1, backLeft: 2 }, { fromBack: true, frontLeft: 0, backLeft: 2 }, { fromBack: true, frontLeft: 0, backLeft: 1 },
    ]);
    expect([0, 1].map(t => turnDraw(true, 1, t).backLeft)).toEqual([2, 1]);
  });
});
