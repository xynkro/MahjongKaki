// Flowers and animals are replaced from the back of the wall. The engine does it all at once; these
// work out what the table shows while you take the tiles yourself, one tap at a time.

/** Your dealt hand after `taps` replacements: what you hold, how many bonus tiles are face up, draws left,
 *  and whether the last draw was a bonus tile again. */
export function openingDraw(hand: number[], opening: number, bonus: number, taps: number) {
  const more = bonus - opening; // replacements that were bonus tiles too
  // Which tiles came from the back makes no odds to the player, so: any more bonus tiles first, then the last of the hand.
  const waiting = opening - Math.max(0, taps - more);
  return { tiles: hand.slice(0, hand.length - waiting), faceUp: opening + Math.min(taps, more), left: bonus - taps, again: taps > 0 && taps <= more };
}

/** One turn's draw, before tap number `taps`: a normal draw starts at the front, a kong's at the back, and every
 *  bonus tile sends you to the back again. */
export function turnDraw(kong: boolean, bonus: number, taps: number) {
  const fromBack = kong || taps > 0;
  return { fromBack, frontLeft: fromBack ? 0 : 1, backLeft: kong ? bonus + 1 - taps : bonus - Math.max(0, taps - 1) };
}
