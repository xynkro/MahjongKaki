import { describe, expect, it } from 'vitest';
import { contact, fibres, noise, relief, tooSlow } from '../src/components/three/look';
import { LONG, THICK } from '../src/components/game/table-layout';

const SIZE = 64;

describe('procedural surfaces', () => {
  it('repeat without a visible seam', () => {
    const n = noise(SIZE, 4, 4, 3, 1);
    const step = (a: number, b: number) => Math.abs(n[a] - n[b]);
    let inside = 0, across = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 1; x < SIZE; x++) inside = Math.max(inside, step(y * SIZE + x, y * SIZE + x - 1));
      across = Math.max(across, step(y * SIZE, y * SIZE + SIZE - 1), step(y, (SIZE - 1) * SIZE + y));
    }
    expect(across).toBeLessThanOrEqual(inside * 1.1);
    expect(Math.min(...n)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...n)).toBeLessThanOrEqual(1);
  });

  it('look the same every visit', () => expect(fibres(SIZE, 3)).toEqual(fibres(SIZE, 3)));

  it('flat ground points straight up; a slope leans away from the rise', () => {
    const flat = relief(new Float32Array(SIZE * SIZE).fill(0.5), SIZE, 4, [0.2, 0.8]);
    expect([...flat.normal.slice(0, 3)]).toEqual([127, 127, 255]);
    expect(flat.orm[0]).toBe(255); // no dip, no shade
    expect(flat.orm[1]).toBe(127); // half way between the two roughnesses
    const ramp = relief(Float32Array.from({ length: SIZE * SIZE }, (_, i) => (i % SIZE) / SIZE), SIZE, 4, [0, 1]);
    expect(ramp.normal[(5 * SIZE + 30) * 4]).toBeLessThan(127);
  });
});

it('contact shade is full under a resting tile, whichever way it stands, and gone when it is high up', () => {
  const s = 30, at = { x: 0, z: 0, ry: 0, s };
  const flat = contact({ ...at, rx: 0, y: (THICK * s) / 2 });
  const faceDown = contact({ ...at, rx: Math.PI, y: (THICK * s) / 2 });
  const standing = contact({ ...at, rx: -Math.PI / 2, y: (LONG * s) / 2 });
  for (const c of [flat, faceDown, standing]) { expect(c.shade).toBeCloseTo(1); expect(c.w).toBeCloseTo(s); }
  expect(flat.d).toBeCloseTo(LONG * s);
  expect(standing.d).toBeCloseTo(THICK * s);
  expect(contact({ ...at, rx: 0, y: 80 }).shade).toBe(0);
});

it('only a phone that is really struggling gives up detail', () => {
  const run = (ms: number) => Array<number>(20).fill(ms);
  expect(tooSlow(run(17))).toBe(false);
  expect(tooSlow(run(34))).toBe(false); // Low Power Mode
  expect(tooSlow(run(55))).toBe(true);
  expect(tooSlow([...run(17), 2500])).toBe(false); // one long hitch
  expect(tooSlow([...run(17).slice(10), ...run(50).slice(10)])).toBe(false); // uneven, but half are fine
  expect(tooSlow([90, 90])).toBe(false); // too few to judge
});
