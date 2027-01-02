// Turns what just happened at the table into what you see and hear: knocks, shouts, flower
// notices, chips crossing the table. Display only; the game never waits for any of it.
import { useEffect, useRef, useState } from 'react';
import { paymentUnits, type GameState } from '@mahjongkaki/game';
import { type BonusTile } from '@mahjongkaki/engine';
import { beforeFlowers, bonusNote, isFresh, payNote, tableEvents } from '../../lib/table-events';
import { kakiAt } from '../../lib/kaki';
import { haptics, sound } from '../../lib/haptics';
import type { Call } from '../../lib/sound';
import type { Mood } from './SeatPlate';

export interface Notice { id: number; text: string; tile?: BonusTile; money?: boolean }
interface Shout { id: number; seat: number; call: Call }

interface Options {
  /** The deal is still playing: announce its flowers afterwards. */
  hold: boolean;
  /** Instant speed: only your own flowers and payments are worth stopping for. */
  quiet: boolean;
  /** Seconds a thrown tile is in the air. */
  flight: number;
  name: (seat: number) => string;
  amount: (units: number) => string;
}

export function useTableEvents(shown: GameState, o: Options) {
  const hs = shown.humanSeat;
  const seen = useRef<GameState | null>(null);
  const nextId = useRef(1);
  const lastPay = useRef(0);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [shout, setShout] = useState<Shout | null>(null);
  const [moods, setMoods] = useState<Partial<Record<number, Mood>>>({});
  const [pays, setPays] = useState<{ id: number; units: number[]; moves: { from: number; to: number }[] } | null>(null);
  const [myBonus, setMyBonus] = useState<{ id: number; tiles: BonusTile[] } | null>(null);

  const sideOf = (seat: number) => ((seat - hs + 4) % 4) as 0 | 1 | 2 | 3;
  const after = (ms: number, fn: () => void) => { window.setTimeout(fn, ms); };

  useEffect(() => {
    if (o.hold) return;
    const opening = seen.current === null && isFresh(shown);
    const prev = seen.current ?? (opening ? beforeFlowers(shown) : shown);
    seen.current = shown;
    const events = tableEvents(prev, shown);
    if (!events.length) return;

    const notes: Notice[] = [];
    const mine: BonusTile[] = [];
    const units = [0, 0, 0, 0];
    const moves: { from: number; to: number }[] = [];
    let flowers = false;
    for (const e of events) {
      if (e.type === 'throw') {
        if (!o.quiet) sound.throw(sideOf(e.seat), o.flight);
      } else if (e.type === 'call') {
        if (o.quiet && e.seat !== hs) continue;
        const id = nextId.current++;
        sound.call(e.call, kakiAt(e.seat, hs).voice, sideOf(e.seat));
        if (e.call !== 'hu' && e.call !== 'zimo') sound.meld(sideOf(e.seat));
        setShout({ id, seat: e.seat, call: e.call });
        setMoods(m => ({ ...m, [e.seat]: 'shout' }));
        after(1300, () => {
          setShout(s => (s?.id === id ? null : s));
          setMoods(m => (m[e.seat] === 'shout' ? { ...m, [e.seat]: undefined } : m));
        });
      } else if (e.type === 'bonus') {
        if (e.seat === hs) mine.push(e.tile);
        if (e.seat !== hs && (opening || o.quiet)) continue; // everyone's opening flowers are on the table to see
        flowers = true;
        notes.push({ id: nextId.current++, text: bonusNote(shown, e.seat, e.tile, o.name), tile: e.tile });
      } else {
        paymentUnits(e.payment).forEach((n, seat) => {
          units[seat] += n;
          if (n < 0) moves.push({ from: seat, to: e.payment.seat });
        });
        notes.push({ id: nextId.current++, text: payNote(e.payment, hs, o.name, o.amount(e.payment.units)), money: true });
      }
    }
    if (mine.length) {
      const id = nextId.current++;
      haptics.flower();
      setMyBonus({ id, tiles: mine });
      after(1500, () => setMyBonus(b => (b?.id === id ? null : b)));
    } else if (flowers) sound.flower();
    if (moves.length) {
      sound.chips(Math.min(8, moves.length * 3), 0.5);
      const id = nextId.current++;
      lastPay.current = id;
      setPays({ id, units, moves });
      setMoods(m => ({ ...m, ...Object.fromEntries(moves.map(v => [v.from, 'wince' as Mood])) }));
      after(2600, () => { if (lastPay.current !== id) return; setPays(null); setMoods(m => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 'wince'))); });
    }
    // Money always gets its line; older flower news gives way when a lot happens at once.
    if (notes.length) setNotices(q => { const all = [...q, ...notes]; return all.filter((n, i) => n.money || i >= all.length - 4); });
  }, [shown, o.hold]); // eslint-disable-line react-hooks/exhaustive-deps

  const notice = notices[0];
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotices(q => q.slice(1)), notice.money ? 3200 : 2600);
    return () => clearTimeout(id);
  }, [notice?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return { notice, shout, moods, pays, myBonus };
}
