// Where every tile on the 3D table sits, worked out from the real shape of the screen so the thrown
// tiles are as big as the space allows. Pure: three/table.ts draws it, Table3D feeds it.
// World units are CSS pixels at the middle of the table: x right, y up, z towards you.
import { type GameState } from '@mahjongkaki/game';
import { tileToIndex, FLOWER_WIND_MAP, SEASON_WIND_MAP, type BonusTile, type Wind } from '@mahjongkaki/engine';
import { wallLayout, seatWindOf, type Dice } from './Wall';

export const TILT = (32 * Math.PI) / 180; // camera lean from straight down
export const CAM_DIST = 1400;
const C = Math.cos(TILT), S = Math.sin(TILT);

// A tile lying down is s wide, LONG × s deep and THICK × s high.
export const LONG = 1.34;
export const THICK = 0.6;
const GAP = 1.5;
/** How long a tile is in the air. Sounds use it to knock on landing. */
export const FLIGHT_MS = 300;

/** s = tile width. rx -90° stands a tile up with its back to you; ry turns it to face a side player. */
export interface Pose { x: number; y: number; z: number; rx: number; ry: number; s: number }
export interface Piece extends Pose {
  key: string;
  /** Atlas index of the face: 0-33 play tiles, 34-37 flowers, 38-41 seasons, 42-45 animals. */
  face?: number;
  /** Gold mat underneath: the latest throw, or a flower that belongs to whoever holds it. */
  glow?: 'last' | 'own';
  /** Rests on another tile, not on the felt. */
  upper?: boolean;
  /** Scores for you: it lands with a few gold sparks. */
  spark?: boolean;
  /** Where it comes from when it first appears. Without it, it is simply there. */
  from?: Pose;
}

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface View { w: number; h: number; compact: boolean; /** Notch insets, sideways. */ padL: number; padR: number }
/** Not a tile: the wind marker in front of whoever dealt first, and the banker's disc. s = width. */
export interface Marker { kind: 'wind' | 'dealer'; seat: number; wind: Wind; x: number; z: number; s: number }
/** Every match starts with seat 0 dealing, and the round's wind moves on when the deal comes back to them. */
export const FIRST_DEALER = 0;
export interface TableLayout { pieces: Piece[]; markers: Marker[]; /** Each seat's spot on screen, px from the top left. */ anchors: { x: number; y: number }[]; throwWidth: number; /** The stack to draw from. */ next: { x: number; y: number } }

const FLOWERS = ['plum', 'orchid', 'chrysanthemum', 'bamboo_flower'] as const;
const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
const ANIMALS = ['cat', 'rat', 'rooster', 'centipede'] as const;
export const BONUS_FACES: BonusTile[] = [
  ...FLOWERS.map(flower => ({ kind: 'flower' as const, flower })),
  ...SEASONS.map(season => ({ kind: 'season' as const, season })),
  ...ANIMALS.map(animal => ({ kind: 'animal' as const, animal })),
];

export function bonusFace(b: BonusTile): number {
  if (b.kind === 'flower') return 34 + FLOWERS.indexOf(b.flower);
  if (b.kind === 'season') return 38 + SEASONS.indexOf(b.season);
  return 42 + ANIMALS.indexOf(b.animal);
}

/** The seat a flower belongs to (null for animals: they score for whoever holds them). */
export function bonusOwner(b: BonusTile, dealerSeat: number): number | null {
  if (b.kind === 'animal') return null;
  const wind = b.kind === 'flower' ? FLOWER_WIND_MAP[b.flower] : SEASON_WIND_MAP[b.season];
  return [0, 1, 2, 3].find(seat => seatWindOf(seat, dealerSeat) === wind)!;
}

/** World rect on the felt that stays inside a screen rect, allowing for perspective. */
function toWorld(v: View, r: Rect): Rect {
  const z = (sy: number) => { const d = sy - v.h / 2; return (d * CAM_DIST) / (C * CAM_DIST + d * S); };
  const z0 = z(r.y0), z1 = z(r.y1);
  const k0 = 1 - (z0 * S) / CAM_DIST, k1 = 1 - (z1 * S) / CAM_DIST;
  const a = r.x0 - v.w / 2, b = r.x1 - v.w / 2;
  return { x0: Math.max(a * k0, a * k1), x1: Math.min(b * k0, b * k1), y0: z0, y1: z1 };
}

/** Screen position of a point on the table. */
export function toScreen(v: View, p: { x: number; y: number; z: number }): { x: number; y: number } {
  const k = CAM_DIST / (CAM_DIST - p.z * S - p.y * C);
  return { x: v.w / 2 + p.x * k, y: v.h / 2 + (p.z * C - p.y * S) * k };
}

/** Biggest tile width up to `max` at which n tiles fit the rect in reading order. */
export function fitWidth(r: Rect, n: number, max: number, gap = GAP): { s: number; cols: number; rows: number } {
  const w = r.x1 - r.x0, d = r.y1 - r.y0;
  const at = (s: number) => ({ s, cols: Math.max(1, Math.floor((w + gap) / (s + gap))), rows: Math.max(1, Math.floor((d + gap) / (s * LONG + gap))) });
  for (let s = max; s > 8; s -= 0.5) { const f = at(s); if (f.cols * f.rows >= n) return f; }
  return at(8);
}

/** Your hand in two rows, upright: how many go on the first. About half, cut between suits when it can be. */
export function firstRow(tiles: number[], max = 7): number {
  if (tiles.length <= max) return max;
  const t = [...tiles].sort((a, b) => a - b);
  const half = Math.ceil(t.length / 2);
  for (let i = half; i <= Math.min(max, half + 1); i++) if (Math.floor(t[i] / 9) !== Math.floor(t[i - 1] / 9)) return i;
  return half;
}

const flat = (x: number, z: number, s: number, lift = 0): Pose => ({ x, y: (THICK * s) / 2 + lift, z, rx: 0, ry: 0, s });

interface Options {
  dice: Dice;
  front?: number;
  back?: number;
  /** The next draw replaces a kong's fourth tile, from the other end of the wall. */
  fromBack?: boolean;
  built?: number;
  showBreak?: boolean;
  handCount: (seat: number) => number;
  /** discardLog index of the throw to hold up, or -1. */
  lastIdx: number;
  hideFlowers?: boolean;
  /** Keep your own sets and flowers this many px clear of the bottom edge (the call bar covers it). */
  raise?: number;
  /** Set by layoutTable itself when `raise` has no free felt: everything makes room instead. */
  reserve?: number;
}

export function layoutTable(state: GameState, v: View, o: Options): TableLayout {
  const { w, h, compact } = v;
  const hs = state.humanSeat;
  const sideSeat = { bottom: hs, right: (hs + 1) % 4, top: (hs + 2) % 4, left: (hs + 3) % 4 };
  const pieces: Piece[] = [];

  // --- Zones, in screen px, as at a real table. Outside in: each player's standing hand, their shown
  // sets and flowers, then the four walls in a ring, and every throw in the middle of it.
  // Sideways, the top corners stay clear for name plates and buttons. ---
  const THROW = 36;
  const L = Math.max(2, v.padL), R = w - Math.max(2, v.padR);
  const handW = compact ? 8 : 14;
  const showS = compact ? 20 : 26;
  const inL = L + handW, inR = R - handW;
  const sideShown = showS * 3 + 2 * GAP + 4;
  const midL = inL + sideShown, midR = inR - sideShown; // between the side players' shown tiles
  const mineH = compact ? 40 : 38;
  const low = h - (o.reserve ?? 0);
  const topClear = compact ? 9 : 46;
  const topShownY = compact ? 9 : 23;
  // The ring: side walls as long as the space between the two players' shown tiles allows.
  const ringTop = topShownY + showS * LONG * C + 3, ringBottom = low - mineH - 2;
  const sideTop = Math.min(ringTop, topClear);
  const STACKS = 19; // the longest side of a wall
  // Upright, one wall and the depth of the next must fit across.
  const wallS = Math.min(14, (compact ? (midR - midL - 22) / (STACKS + LONG) : (ringBottom - sideTop) / C / STACKS) - 0.6);
  const P = wallS + 0.6, wallLong = STACKS * P + 10, // with room for the break
     wallBand = wallS * LONG + 4, wallDeep = wallBand * C + 2 * THICK * wallS * S;
  const y0 = ringTop + wallDeep + 2, y1 = ringBottom - wallDeep - 1; // throws live between these
  // The throws: one pool filling outwards from the middle. Big tiles for the first 27, then one size
  // smaller, which a long hand still fits.
  const LOOSE = 2.5; // room between throws to lie askew without touching
  const mid = (midL + midR) / 2, widest = midR - midL - 2 * wallBand - 4;
  const most = toWorld(v, { x0: mid - widest / 2, x1: mid + widest / 2, y0, y1 });
  // A claimed throw leaves the pool but makes a set, so this never goes down: no tile changes size and back.
  const thrown = state.discardLog.length + state.melds.flat().length, EARLY = 27;
  const big = fitWidth(most, 40, THROW, LOOSE), full = thrown <= EARLY ? big : fitWidth(most, thrown <= 66 ? 66 : 80 /* the most a wall can give */, THROW, LOOSE);
  // Nearest the middle first. The order never depends on how many are down, so nothing already thrown moves.
  const places = (f: typeof full) => {
    const dx = f.s + LOOSE, dz = f.s * LONG + LOOSE;
    return Array.from({ length: f.cols * f.rows }, (_, k) => ({ x: ((k % f.cols) - (f.cols - 1) / 2) * dx, z: (Math.floor(k / f.cols) - (f.rows - 1) / 2) * dz }))
      .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  };
  const slots = places(full);
  // Seen from above and in front, a tile's height hides what is behind it: sit the pool a little nearer.
  const nearer = (f: typeof full) => Math.max(0, Math.min((most.y1 - most.y0 - f.rows * (f.s * LONG + LOOSE)) / 2, (THICK * f.s * S) / C / 2));
  // The walls start as a square round them and are pushed apart as they pile up: sideways the ring
  // gets wider, upright it gets longer.
  const length = (f: typeof full, at: typeof slots, n: number) =>
    2 * Math.max(0, ...at.slice(0, n).map(p => Math.abs(compact ? p.z : p.x))) + f.s * (compact ? LONG : 1) + LOOSE + 10 + (compact ? 2 * nearer(f) : 0);
  const grown = Math.max(wallLong, length(big, places(big), Math.min(thrown, EARLY)), thrown > EARLY ? length(full, slots, thrown) : 0);
  const ringX = compact ? most.x1 - most.x0 : Math.min(most.x1 - most.x0, grown);
  const ringD = compact ? Math.min(most.y1 - most.y0, grown) : most.y1 - most.y0;
  const cx = (most.x0 + most.x1) / 2, cz = (most.y0 + most.y1) / 2;

  const sides = ['bottom', 'right', 'top', 'left'] as const;
  const zAt = (sy: number) => toWorld(v, { x0: 0, x1: w, y0: sy, y1: sy }).y0;
  const xAt = (sx: number, sy = h / 2) => (sx - w / 2) * (1 - (zAt(sy) * S) / CAM_DIST);
  const handZ = (zAt(compact ? 4 : 42) + zAt(h - 2)) / 2, ringZ = compact ? cz : (zAt(sideTop) + zAt(ringBottom)) / 2;

  // Where each player's hand is: throws fly out from here, draws fly in.
  const handAt: Record<(typeof sides)[number], Pose> = {
    bottom: { ...flat(0, zAt(h + 30), THROW * 1.7, 60) },
    top: { ...flat(0, zAt(14), THROW, 20) },
    left: { ...flat(xAt(L + 5), handZ, THROW, 20) },
    right: { ...flat(xAt(R - 5), handZ, THROW, 20) },
  };

  // --- Walls ---
  const lay = wallLayout(state, o.dice, o.front, o.back, o.fromBack);
  const ring = ['bottom', 'left', 'top', 'right'] as const; // clockwise on screen, as wallLayout returns them
  let next = { x: 0, y: 0, z: 0 };
  // Upright, each wall runs on past one corner and stops short of the next, like a pinwheel.
  // Sideways, the side walls are longer than the ring is deep, so the other two sit between them.
  const turn = (size: number) => Math.max((wallLong - size) / 2, ((size + 2 * wallBand - wallLong) / 2) * 0.7);
  const turnX = compact ? turn(ringX) : ((ringX - wallLong) / 2) * 0.8, turnZ = compact ? turn(ringD) : 0;
  lay.sides.forEach((side, si) => {
    const where = ring[si];
    const brkK = lay.brk - lay.starts[si];
    const broken = o.showBreak !== false && brkK > 0 && brkK < side.count;
    for (let k = 0; k < side.count; k++) {
      const i = lay.starts[si] + k;
      if (o.built !== undefined && i >= o.built) continue;
      const along = (k + 0.5) * P - (side.count * P) / 2 + (broken ? (k >= brkK ? 5 : -5) : 0);
      const pos =
        where === 'bottom' ? { x: cx - along - turnX, z: cz + ringD / 2 + wallBand / 2, ry: 0 }
        : where === 'top' ? { x: cx + along + turnX, z: cz - ringD / 2 - wallBand / 2, ry: 0 }
        : where === 'left' ? { x: cx - ringX / 2 - wallBand / 2, z: ringZ - along - turnZ, ry: Math.PI / 2 }
        : { x: cx + ringX / 2 + wallBand / 2, z: ringZ + along + turnZ, ry: Math.PI / 2 };
      if (i === lay.next) next = { x: pos.x, y: wallS, z: pos.z };
      for (let n = 0; n < Math.max(0, lay.left[i]); n++) {
        const at: Pose = { x: pos.x, y: (n + 0.5) * THICK * wallS, z: pos.z, rx: Math.PI, ry: pos.ry, s: wallS };
        pieces.push({ key: `w${i}-${n}`, upper: n > 0, ...at, from: o.built !== undefined ? { ...at, y: at.y + 70 } : undefined });
      }
    }
  });
  // Each seat keeps a strip beside its own sets for its markers.
  const MARK = compact ? 26 : 30;
  const marks = [0, 1, 2, 3].map(seat => (['wind', 'dealer'] as const).filter(k => seat === (k === 'wind' ? FIRST_DEALER : state.dealerSeat)));
  const markers: Marker[] = [];
  const mark = (seat: number, r: Rect, dir: 1 | -1, s = MARK) => marks[seat].forEach((kind, i) => markers.push({
    kind, seat, wind: state.prevailingWind, s,
    x: (dir === 1 ? r.x0 + MARK / 2 : r.x1 - MARK / 2) + dir * i * (MARK + 4), z: (r.y0 + r.y1) / 2,
  }));
  const fromWall: Pose = { ...next, rx: Math.PI, ry: 0, s: wallS };

  for (const side of sides) {
    const seat = sideSeat[side];

    // --- Standing hands (yours is the real one on the rail) ---
    if (side !== 'bottom' && !(compact && side === 'top')) {
      const n = o.handCount(seat), s = side === 'top' ? 16 : Math.min(15, (h - (compact ? 4 : 42)) / 14.6 / C);
      for (let k = 0; k < n; k++) {
        const a = (k - (n - 1) / 2) * (s + 0.6);
        const at: Pose = { x: side === 'top' ? a : handAt[side].x, y: (LONG * s) / 2, z: side === 'top' ? zAt(17) : handZ + a, rx: -Math.PI / 2, ry: side === 'top' ? 0 : side === 'left' ? Math.PI / 2 : -Math.PI / 2, s };
        pieces.push({ key: `h${seat}-${k}`, ...at, from: fromWall });
      }
    }

    // --- Shown sets and flowers ---
    const melds = state.melds[seat].map((m, mi) => m.tiles.map((t, k) => ({ key: `m${seat}-${mi}-${k}`, face: tileToIndex(t), own: false })));
    const bonus = (o.hideFlowers ? [] : state.flowers[seat]).map((b, k) => ({ key: `f${seat}-${k}`, face: bonusFace(b), own: bonusOwner(b, state.dealerSeat) === seat || b.kind === 'animal' }));
    const put = (t: { key: string; face: number; own: boolean }, x: number, z: number, s: number, lift = 0) =>
      pieces.push({ key: t.key, upper: lift > 0, face: t.face, glow: t.own ? 'own' : undefined, spark: t.own && side === 'bottom', ...flat(x, z, s, lift), from: t.key[0] === 'f' ? fromWall : handAt[side] });

    if (side === 'top' || side === 'bottom') {
      // One line, a little space between sets. Yours is the biggest thing on the table.
      const edge = compact ? inL + 4 : 150; // sideways, your name plate has the corner
      const r = toWorld(v, side === 'top'
        ? { x0: compact ? midL : w / 2 - 138, x1: compact ? midR : w / 2 + 138, y0: topShownY, y1: topShownY + showS * LONG * C }
        : { x0: compact ? edge : v.padL + edge, x1: w - (compact ? edge : v.padR + 60), y0: low - mineH, y1: low - 2 });
      const taken = marks[seat].length * (MARK + 4);
      if (taken) { mark(seat, r, side === 'top' ? -1 : 1, compact && side === 'top' ? 21 : MARK); if (side === 'top') r.x1 -= taken + 4; else r.x0 += taken + 4; }
      const width = (s: number) => melds.length * (3 * (s + 1) + s * 0.35) + bonus.length * (s + 1);
      let s = side === 'top' ? (compact ? 20 : showS) : compact ? 30 : 31;
      while (s > 10 && width(s) > r.x1 - r.x0) s -= 0.5;
      let x = (r.x0 + r.x1) / 2 - width(s) / 2 + s / 2;
      const z = (r.y0 + r.y1) / 2;
      for (const m of melds) {
        m.forEach((t, k) => put(t, k === 3 ? x + (s + 1) : x + k * (s + 1), z, s, k === 3 ? THICK * s : 0)); // a kong's fourth rides on top
        x += 3 * (s + 1) + s * 0.35;
      }
      for (const t of bonus) { put(t, x, z, s); x += s + 1; }
    } else {
      // Three across beside their wall: one set a row, then flowers.
      const rows = [...melds, ...Array.from({ length: Math.ceil(bonus.length / 3) }, (_, i) => bonus.slice(i * 3, i * 3 + 3))];
      const from = topClear + (compact ? 2 : 11), end = low - mineH - 6;
      const foot = marks[seat].length ? end - MARK - 4 : end; // the markers sit at the near end
      const [x0, x1] = side === 'left' ? [inL + 2, midL - 2] : [midR + 2, inR - 2];
      if (marks[seat].length) mark(seat, toWorld(v, { x0, x1, y0: foot, y1: end }), side === 'left' ? 1 : -1);
      const r = toWorld(v, { x0, x1, y0: from, y1: Math.min(foot, from + 6 + rows.length * (showS * LONG * C + GAP)) }); // no deeper than they need: the far end is wider
      const s = Math.min((r.x1 - r.x0 - 2 * GAP) / 3, ((r.y1 - r.y0) / Math.max(1, rows.length) - GAP) / LONG);
      rows.forEach((row, ri) => row.forEach((t, k) =>
        put(t, r.x0 + s / 2 + (k === 3 ? 1 : k) * (s + GAP), r.y0 + (ri + 0.5) * (s * LONG + GAP), s, k === 3 ? THICK * s : 0)));
    }
  }

  // --- Throws ---
  const throwWidth = full.s;
  state.discardLog.forEach((d, i) => {
    const last = i === o.lastIdx, at = slots[Math.min(i, slots.length - 1)];
    const askew = Math.sin(i * 12.9898 + d.tile * 78.233); // -1..1, the same every time
    // The latest throw is held up, a little bigger, until the next one lands.
    pieces.push({
      key: `d${i}`, face: d.tile, glow: last ? 'last' : undefined, from: handAt[sides.find(x => sideSeat[x] === d.player)!],
      ...flat(cx + at.x, cz + nearer(full) + at.z, last ? throwWidth * 1.15 : throwWidth, last ? 14 : 0), ry: last ? 0 : askew * 0.06,
    });
  });

  if (o.raise) {
    const mine = pieces.filter(p => p.key.startsWith(`m${hs}-`) || p.key.startsWith(`f${hs}-`));
    const others = pieces.filter(p => (p.face !== undefined || p.key[0] === 'w') && !mine.includes(p));
    const half = (p: Piece) => (Math.abs(Math.sin(p.ry)) > 0.5 ? { x: (p.s * LONG) / 2, z: p.s / 2 } : { x: p.s / 2, z: (p.s * LONG) / 2 }); // a side wall lies crossways
    const dz = zAt(h - 2) - zAt(h - 2 - o.raise);
    const hits = (a: Piece, b: Piece) => Math.abs(a.x - b.x) < half(a).x + half(b).x && Math.abs(a.z - dz - b.z) < half(a).z + half(b).z;
    if (mine.some(a => others.some(b => hits(a, b)))) return layoutTable(state, v, { ...o, raise: 0, reserve: o.raise });
    for (const p of mine) p.z -= dz;
  }

  const anchors: { x: number; y: number }[] = [];
  anchors[sideSeat.bottom] = { x: w / 2, y: h - mineH - 52 };
  anchors[sideSeat.top] = { x: w / 2, y: 50 };
  anchors[sideSeat.left] = { x: L + 90, y: h / 2 };
  anchors[sideSeat.right] = { x: R - 90, y: h / 2 };
  return { pieces, markers, anchors, throwWidth, next: toScreen(v, next) };
}
