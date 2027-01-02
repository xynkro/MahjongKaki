import { expect, it } from 'vitest';
import { arrange, dropTarget, moveTile } from '../src/lib/arrange';

it('keeps your order, adds new tiles on the right, and lets go of thrown ones', () => {
  expect(arrange(null, [9, 3, 5])).toEqual([3, 5, 9]);
  const mine = moveTile([3, 5, 5, 9], 3, 0);
  expect(mine).toEqual([9, 3, 5, 5]);
  expect(arrange(mine, [3, 5, 5, 9, 1])).toEqual([9, 3, 5, 5, 1]);
  expect(arrange([9, 3, 5, 5, 1], [3, 5, 9, 1])).toEqual([9, 3, 5, 1]);
});

it('tells moving between the two rows from throwing', () => {
  const slots = Array.from({ length: 14 }, (_, i) => ({ x: (i % 7) * 50, y: i < 7 ? 0 : 72 }));
  expect(dropTarget(slots, 10, 0, -70, 52)).toBe(3); // up from the bottom row lands in the top row
  expect(dropTarget(slots, 10, 0, -130, 52)).toBe('throw');
  expect(dropTarget(slots, 2, 4, -56, 52)).toBe('throw');
  expect(dropTarget(slots, 2, 104, 6, 52)).toBe(4);
  expect(dropTarget(slots, 2, 10, -20, 52)).toBe(2); // a wobble goes back where it was
});
