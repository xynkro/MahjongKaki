// The sums behind the table's look: seamless noise, relief maps, contact shade and the slow-phone
// check. Pure, so it can be tested; surfaces.ts turns it into textures and shaders.
import { rng } from '../../lib/rng';
import { LONG, THICK, type Pose } from '../game/table-layout';

/** Layered noise, 0..1, that repeats without a seam. cx × cy = cells across; unequal gives a grain. */
export function noise(size: number, cx: number, cy: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  const rand = rng(seed);
  let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++, amp /= 2) {
    const w = cx << o, h = cy << o;
    const grid = Float32Array.from({ length: w * h }, rand);
    const ease = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * h, y0 = Math.floor(gy), ty = ease(gy - y0), y1 = (y0 + 1) % h;
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * w, x0 = Math.floor(gx), tx = ease(gx - x0), x1 = (x0 + 1) % w;
        const a = grid[y0 * w + x0], b = grid[y0 * w + x1], c = grid[y1 * w + x0], d = grid[y1 * w + x1];
        out[y * size + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
      }
    }
    sum += amp;
  }
  return out.map(v => v / sum);
}

/** Wool felt: thousands of short crossing fibres pressed flat. Repeats without a seam. */
export function fibres(size: number, seed: number): Float32Array {
  const out = noise(size, 8, 8, 3, seed).map(v => v * 0.35);
  const rand = rng(seed + 1);
  for (let i = 0; i < size * 22; i++) {
    let x = rand() * size, y = rand() * size, dir = rand() * Math.PI * 2;
    const len = 8 + rand() * 18, lift = 0.25 + rand() * 0.55, bend = (rand() - 0.5) * 0.16;
    for (let k = 0; k < len; k++, dir += bend) {
      x += Math.cos(dir); y += Math.sin(dir);
      const at = ((Math.floor(y) % size + size) % size) * size + ((Math.floor(x) % size + size) % size);
      out[at] = Math.max(out[at], lift * Math.sin((Math.PI * k) / len));
    }
  }
  return out;
}

/** A height map as two textures: `normal` (tangent space) and `orm` (red = shade in the dips, green = roughness, blue = height). */
export function relief(height: Float32Array, size: number, strength: number, rough: [low: number, high: number]): { normal: Uint8Array; orm: Uint8Array } {
  const normal = new Uint8Array(size * size * 4), orm = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, h = at(x, y);
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y - 1) - at(x, y + 1)) * strength;
    const k = 127.5 / Math.hypot(nx, ny, 1);
    normal.set([nx * k + 127.5, ny * k + 127.5, k + 127.5, 255], i);
    const around = (at(x - 2, y) + at(x + 2, y) + at(x, y - 2) + at(x, y + 2)) / 4;
    const dip = Math.min(1, Math.max(0, 1 - (around - h) * 1.6));
    orm.set([dip * 255, (rough[0] + (rough[1] - rough[0]) * h) * 255, h * 255, 255], i);
  }
  return { normal, orm };
}

/** The dark patch a tile presses into the felt: its footprint and strength (0 = none). */
export function contact(p: Pose): { w: number; d: number; shade: number } {
  const c = Math.abs(Math.cos(p.rx)), s = Math.abs(Math.sin(p.rx)); // lying down, or standing up
  const gap = Math.max(0, p.y - ((THICK * c + LONG * s) * p.s) / 2);
  const spread = 1 + gap / 60;
  return { w: p.s * spread, d: (LONG * c + THICK * s) * p.s * spread, shade: Math.max(0, 1 - gap / 44) };
}

/** True when the typical frame is too slow to look smooth (a few hitches don't count). Low Power Mode caps a healthy iPhone at
 *  33 ms a frame, so the bar sits below that. */
export const tooSlow = (ms: number[]): boolean => ms.length >= 16 && ms.filter(t => t > 42).length > ms.length * 0.6;
