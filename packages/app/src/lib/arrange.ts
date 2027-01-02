// Your hand in the order you put it. null means sorted for you, which is how every hand starts.

/** Tiles you have placed stay put; anything new joins at the right-hand end, as at a real table. */
export function arrange(order: number[] | null, tiles: number[]): number[] {
  const rest = [...tiles].sort((a, b) => a - b);
  if (!order) return rest;
  const kept = order.filter(t => {
    const i = rest.indexOf(t);
    if (i >= 0) rest.splice(i, 1);
    return i >= 0;
  });
  return [...kept, ...rest];
}

export function moveTile(tiles: number[], from: number, to: number): number[] {
  const out = [...tiles];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

export interface Slot { x: number; y: number }

/** Where a dragged tile would land: another slot in the hand, or thrown if let go well above it. */
export function dropTarget(slots: Slot[], from: number, dx: number, dy: number, throwAbove: number): number | 'throw' {
  const x = slots[from].x + dx, y = slots[from].y + dy;
  if (y < Math.min(...slots.map(s => s.y)) - throwAbove) return 'throw';
  const far = (s: Slot) => (s.x - x) ** 2 + (s.y - y) ** 2;
  return slots.reduce((best, s, i) => (far(s) < far(slots[best]) ? i : best), from);
}
