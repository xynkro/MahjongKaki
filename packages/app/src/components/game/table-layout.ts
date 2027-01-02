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
export function fitWidth(r: Rect, n: number, max: number): { s: number; cols: number } {
  const w = r.x1 - r.x0, d = r.y1 - r.y0;
  for (let s = max; s > 8; s -= 0.5) {
    const cols = Math.floor((w + GAP) / (s + GAP));
    if (cols * Math.floor((d + GAP) / (s * LONG + GAP)) >= n) return { s, cols };
  }
  return { s: 8, cols: Math.max(1, Math.floor((w + GAP) / (8 + GAP))) };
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

  // --- Zones, in screen px. Outside in: standing hand, wall, shown sets and flowers, throws.
  // The top corners stay clear for the side players' name plates. ---
  const THROW = 32;
  const L = Math.max(2, v.padL), R = w - Math.max(2, v.padR);
  const handW = compact ? 8 : 14;
  const topClear = compact ? 4 : 42;
  const wallS = Math.min(compact ? 9 : 14, (h - topClear) / 19 / C - 1);
  const wallBand = wallS * LONG + 3;
  const showS = compact ? 20 : 26;
  const sideShown = showS * 3 + 2 * GAP + 4;
  const inL = L + handW + wallBand, inR = R - handW - wallBand; // inside the side walls
  const topWallY = compact ? 2 : 22, topShownY = topWallY + (compact ? 20 : 26); // upright, no room for the backs across from you
  const mineH = compact ? 40 : 38;
  const low = h - (o.reserve ?? 0);
  const botWallY = low - mineH - (compact ? 18 : 24);
  const y0 = topShownY + showS * LONG * C + 6, y1 = botWallY - 5; // throws live between these
  const midL = inL + sideShown, midR = inR - sideShown;

  // Share the middle out between the four players in whichever way gives the biggest tiles. Room
  // grows three throws at a time, so tiles start big and settle a size down only now and then.
  const counts = [0, 0, 0, 0];
  for (const d of state.discardLog) counts[d.player]++;
  const plan = Math.max(compact ? 12 : 15, 3 * Math.ceil(Math.max(...counts) / 3));
  type Zones = Record<'bottom' | 'top' | 'left' | 'right', Rect>;
  const splits: Zones[] = [];
  for (let f = 0.14; f < 0.5; f += 0.02) {
    const cw = (midR - midL) * f, ch = (y1 - y0) * f, cx = (midL + midR) / 2, cy = (y0 + y1) / 2;
    splits.push({ // the sides take the full height, top and bottom share the middle
      left: { x0: midL, y0, x1: midL + cw - 3, y1 }, right: { x0: midR - cw + 3, y0, x1: midR, y1 },
      top: { x0: midL + cw + 3, y0, x1: midR - cw - 3, y1: cy - 2 }, bottom: { x0: midL + cw + 3, y0: cy + 2, x1: midR - cw - 3, y1 },
    }, { // top and bottom take the full width, the sides share the band between
      top: { x0: midL, y0, x1: midR, y1: y0 + ch - 2 }, bottom: { x0: midL, y0: y1 - ch + 2, x1: midR, y1 },
      left: { x0: midL, y0: y0 + ch + 2, x1: cx - 3, y1: y1 - ch - 2 }, right: { x0: cx + 3, y0: y0 + ch + 2, x1: midR, y1: y1 - ch - 2 },
    });
  }
  const widest = (z: Zones) => Math.min(...Object.values(z).map(r => fitWidth(toWorld(v, r), plan, THROW).s));
  const zones = splits.reduce((best, z) => { const s = widest(z); return s > best.s ? { z, s } : best; }, { z: splits[0], s: 0 }).z;

  const sides = ['bottom', 'right', 'top', 'left'] as const;
  const zAt = (sy: number) => toWorld(v, { x0: 0, x1: w, y0: sy, y1: sy }).y0;
  const xAt = (sx: number, sy = h / 2) => (sx - w / 2) * (1 - (zAt(sy) * S) / CAM_DIST);
  const midZ = (zAt(topClear) + zAt(h - 2)) / 2;

  // Where each player's hand is: throws fly out from here, draws fly in.
  const handAt: Record<(typeof sides)[number], Pose> = {
    bottom: { ...flat(0, zAt(h + 30), THROW * 1.7, 60) },
    top: { ...flat(0, zAt(14), THROW, 20) },
    left: { ...flat(xAt(L + 5), midZ, THROW, 20) },
    right: { ...flat(xAt(R - 5), midZ, THROW, 20) },
  };

  // --- Walls ---
  const lay = wallLayout(state, o.dice, o.front, o.back);
  const ring = ['bottom', 'left', 'top', 'right'] as const; // clockwise on screen, as wallLayout returns them
  let next = { x: 0, y: 0, z: 0 };
  const P = wallS + 0.6;
  lay.sides.forEach((side, si) => {
    const where = ring[si];
    const brkK = lay.brk - lay.starts[si];
    const broken = o.showBreak !== false && brkK > 0 && brkK < side.count;
    for (let k = 0; k < side.count; k++) {
      const i = lay.starts[si] + k;
      if (o.built !== undefined && i >= o.built) continue;
      const along = (k + 0.5) * P - (side.count * P) / 2 + (broken ? (k >= brkK ? 5 : -5) : 0);
      const pos =
        where === 'bottom' ? { x: -along, z: zAt(botWallY + 12), ry: 0 }
        : where === 'top' ? { x: along, z: zAt(topWallY + 12), ry: 0 }
        : where === 'left' ? { x: xAt(L + handW + wallBand / 2), z: midZ - along, ry: Math.PI / 2 }
        : { x: xAt(R - handW - wallBand / 2), z: midZ + along, ry: Math.PI / 2 };
      if (i === lay.next) next = { x: pos.x, y: wallS, z: pos.z };
      for (let n = 0; n < Math.max(0, lay.left[i]); n++) {
        const at: Pose = { x: pos.x, y: (n + 0.5) * THICK * wallS, z: pos.z, rx: Math.PI, ry: pos.ry, s: wallS };
        pieces.push({ key: `w${i}-${n}`, ...at, from: o.built !== undefined ? { ...at, y: at.y + 70 } : undefined });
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
      const n = o.handCount(seat), s = side === 'top' ? 16 : Math.min(15, (h - topClear) / 14.6 / C);
      for (let k = 0; k < n; k++) {
        const a = (k - (n - 1) / 2) * (s + 0.6);
        const at: Pose = { x: side === 'top' ? a : handAt[side].x, y: (LONG * s) / 2, z: side === 'top' ? zAt(18) : midZ + a, rx: -Math.PI / 2, ry: side === 'top' ? 0 : side === 'left' ? Math.PI / 2 : -Math.PI / 2, s };
        pieces.push({ key: `h${seat}-${k}`, ...at, from: fromWall });
      }
    }

    // --- Shown sets and flowers ---
    const melds = state.melds[seat].map((m, mi) => m.tiles.map((t, k) => ({ key: `m${seat}-${mi}-${k}`, face: tileToIndex(t), own: false })));
    const bonus = (o.hideFlowers ? [] : state.flowers[seat]).map((b, k) => ({ key: `f${seat}-${k}`, face: bonusFace(b), own: bonusOwner(b, state.dealerSeat) === seat || b.kind === 'animal' }));
    const put = (t: { key: string; face: number; own: boolean }, x: number, z: number, s: number, lift = 0) =>
      pieces.push({ key: t.key, face: t.face, glow: t.own ? 'own' : undefined, ...flat(x, z, s, lift), from: t.key[0] === 'f' ? fromWall : handAt[side] });

    if (side === 'top' || side === 'bottom') {
      // One line, a little space between sets. Yours is the biggest thing on the table.
      const edge = compact ? inL + 4 : 150; // sideways, your name plate has the corner
      const r = toWorld(v, side === 'top'
        ? { x0: midL, x1: midR, y0: topShownY, y1: topShownY + 30 }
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
      const foot = marks[seat].length ? y1 - MARK - 4 : y1; // the markers sit at the near end
      if (marks[seat].length) mark(seat, toWorld(v, side === 'left' ? { x0: inL + 2, x1: midL - 2, y0: foot, y1 } : { x0: midR + 2, x1: inR - 2, y0: foot, y1 }), side === 'left' ? 1 : -1);
      const yEnd = Math.min(foot, y0 + 6 + rows.length * (showS * LONG * C + GAP)); // no deeper than they need: the far end is wider
      const r = toWorld(v, side === 'left'
        ? { x0: inL + 2, x1: midL - 2, y0, y1: yEnd } : { x0: midR + 2, x1: inR - 2, y0, y1: yEnd });
      const s = Math.min((r.x1 - r.x0 - 2 * GAP) / 3, ((r.y1 - r.y0) / Math.max(1, rows.length) - GAP) / LONG);
      rows.forEach((row, ri) => row.forEach((t, k) =>
        put(t, r.x0 + s / 2 + (k === 3 ? 1 : k) * (s + GAP), r.y0 + (ri + 0.5) * (s * LONG + GAP), s, k === 3 ? THICK * s : 0)));
    }
  }

  // --- Throws, in the order they were thrown, left to right then down ---
  let throwWidth = THROW;
  for (const side of sides) {
    const seat = sideSeat[side];
    const mine = state.discardLog.map((d, i) => ({ ...d, i })).filter(d => d.player === seat);
    const r = toWorld(v, zones[side]);
    const { s, cols } = fitWidth(r, plan, THROW);
    throwWidth = Math.min(throwWidth, s);
    const inset = (r.x1 - r.x0 - (cols * (s + GAP) - GAP)) / 2;
    mine.forEach((d, k) => {
      const last = d.i === o.lastIdx;
      // The latest throw is held up, a little bigger, until the next one lands.
      pieces.push({
        key: `d${d.i}`, face: d.tile, glow: last ? 'last' : undefined, from: handAt[side],
        ...flat(r.x0 + inset + s / 2 + (k % cols) * (s + GAP), r.y0 + s * LONG / 2 + Math.floor(k / cols) * (s * LONG + GAP), last ? s * 1.2 : s, last ? 14 : 0),
      });
    });
  }

  if (o.raise) {
    const mine = pieces.filter(p => p.key.startsWith(`m${hs}-`) || p.key.startsWith(`f${hs}-`));
    const others = pieces.filter(p => p.face !== undefined && !mine.includes(p));
    const dz = zAt(h - 2) - zAt(h - 2 - o.raise);
    const hits = (a: Piece, b: Piece) => Math.abs(a.x - b.x) < (a.s + b.s) / 2 && Math.abs(a.z - dz - b.z) < ((a.s + b.s) / 2) * LONG;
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
