import { expect, it } from 'vitest';
import { createGame, type GameState } from '@mahjongkaki/game';
import { pung, suit } from '@mahjongkaki/engine';
import { revealOrder } from '../src/components/game/WinReveal';

it('turns over every tile once, with the winning tile last', () => {
  const s = { ...createGame(0, 0), melds: [[], [pung(suit('dot', 5), true)], [], []], hands: [[], [8, 3, 4, 5, 3, 3, 27, 27, 6, 7, 3], [], []] } as unknown as GameState;
  const all = revealOrder(s, 1, 3);
  expect(all).toHaveLength(14);
  expect(all[13]).toBe(3);
  expect([...all.slice(3)].sort((a, b) => a - b)).toEqual([...s.hands[1]].sort((a, b) => a - b));
});
