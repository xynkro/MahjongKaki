import { describe, it, expect } from 'vitest';
import { shanten, ukeire, createWallTiles, drawFromWall } from '../src/index.js';
import { tileToIndex, type PlayTile } from '@mahjongkaki/engine';

// bamboo 0-8, characters 9-17, dots 18-26, winds 27-30, dragons 31-33
describe('distance to ready', () => {
  it('counts sets already shown on the table', () => {
    // 1 2 3 7 9 9 characters, South, Red, with two sets shown: one tile from ready.
    expect(shanten([9, 10, 11, 15, 17, 17, 28, 31])).toBe(1);
    expect(shanten([9, 10, 11, 17, 17, 31, 31])).toBe(0);
  });

  it('a loose tile in front does not hide the rest of the hand', () => {
    // Loose 1 of bamboo, then three runs and a pair, and two loose honours... one tile short of ready twice over.
    expect(shanten([0, 9, 10, 11, 12, 13, 14, 18, 19, 20, 25, 25, 27])).toBe(1);
  });

  it('is quick enough to weigh every throw on a phone', () => {
    const messy = [0, 1, 3, 5, 6, 8, 10, 12, 13, 15, 19, 21, 23, 28];
    const t = performance.now();
    for (let i = 0; i < 5; i++) ukeire(messy);
    expect((performance.now() - t) / 5).toBeLessThan(150);
  });
});

it('a flower is replaced by the tile from the back of the wall', () => {
  const all = createWallTiles();
  const [f1, f2] = all.filter(t => t.isBonus);
  const [a, b] = all.filter(t => !t.isBonus && tileToIndex(t.tile as PlayTile) < 2).filter((_, i) => i % 4 === 0);
  const wall = [f1, a], dead = [f2, b];
  expect(drawFromWall(wall, dead)).toEqual({ tile: tileToIndex(b.tile as PlayTile), bonusTiles: [f1.tile, f2.tile] });
  expect(wall).toEqual([a]);
});
