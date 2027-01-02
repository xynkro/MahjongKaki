// The table on screen: a WebGL scene (three/table.ts, loaded on demand) laid out to fill whatever
// space it is given, the same table in words for screen readers, and the marker on the wall.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { type GameState } from '@mahjongkaki/game';
import { tileToIndex, type Wind } from '@mahjongkaki/engine';
import { tileName } from '../../lib/coach';
import { useDisplay } from '../../lib/display';
import { prefersReducedMotion } from '../three/motion';
import type { TableHandle } from '../three/table';
import type { Call } from '../../lib/sound';
import { type Dice } from './Wall';
import { FIRST_DEALER, FLIGHT_MS, HOLD_MS, layoutTable, toScreen, type TableLayout, type View } from './table-layout';

const WIND_EN: Record<Wind, string> = { east: 'East', south: 'South', west: 'West', north: 'North' };

interface TableProps {
  state: GameState;
  dice: Dice;
  front?: number;
  back?: number;
  built?: number;
  showBreak?: boolean;
  glowNext?: boolean;
  fromBack?: boolean;
  /** Tiles each seat holds right now (the deal intro shows fewer). */
  handCount: (seat: number) => number;
  seatName: (seat: number) => string;
  /** Index into discardLog of the throw to hold up, or -1. */
  lastIdx: number;
  /** Upright phone: a taller, narrower table. */
  compact?: boolean;
  /** Lift your own sets and flowers this many px, clear of the call bar. */
  raise?: number;
  /** Deal intro before the flowers step: bonus tiles haven't been laid out yet. */
  hideFlowers?: boolean;
  /** False at instant speed: tiles jump straight to their places. */
  animate: boolean;
  /** Your tile is waiting and you touched its stack. */
  onDraw?: () => void;
  /** A player's flowers or sets were touched. */
  onSeat?: (seat: number) => void;
  /** The call being shouted now: pung, kong and hu shake the table as they land. */
  shout?: { id: number; call: Call } | null;
  /** No WebGL on this phone: the board shows the flat rows instead. */
  onFail: () => void;
  /** Name plates and effects, placed from each seat's spot on screen. */
  children?: (anchors: { x: number; y: number }[]) => ReactNode;
}

const px = (v: string) => parseFloat(v) || 0;

export function Table3D(props: TableProps) {
  const { state, glowNext, onFail, animate, compact, children } = props;
  const { tileMode } = useDisplay();
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<TableHandle | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [ready, setReady] = useState(0);
  const drawnView = useRef<View | null>(null); // the screen shape last drawn; a new shape redraws in place

  useLayoutEffect(() => {
    const el = host.current!;
    const measure = () => {
      const cs = getComputedStyle(el);
      if (el.clientWidth && el.clientHeight) setView({ w: el.clientWidth, h: el.clientHeight, compact: Boolean(compact), padL: px(cs.paddingLeft), padR: px(cs.paddingRight) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [compact]);

  // One renderer per mount; a new one if the tile labels change, since the faces are printed once.
  useEffect(() => {
    let off = false;
    import('../three/table')
      .then(m => (off ? null : m.createTable(host.current!, { labels: tileMode, lost: () => { if (!off) onFail(); } })))
      .then(t => {
        if (!t) return;
        if (off) { t.dispose(); return; }
        handle.current = t;
        drawnView.current = null;
        setReady(n => n + 1);
      })
      .catch(err => { console.warn('3D table unavailable', err); if (!off) onFail(); });
    return () => { off = true; handle.current?.dispose(); handle.current = null; };
  }, [tileMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const layout = useMemo(
    () => (view ? layoutTable(state, view, props) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, view, props.front, props.back, props.fromBack, props.built, props.showBreak, props.glowNext, props.lastIdx, props.hideFlowers, props.raise, props.dice, [0, 1, 2, 3].map(props.handCount).join()],
  );
  useEffect(() => {
    if (!layout || !handle.current) return;
    // The first picture (or a resumed hand) is simply there; only changes move.
    handle.current.update(layout.pieces, layout.markers, { animate: animate && (drawnView.current === view || props.built !== undefined) && !prefersReducedMotion() });
    drawnView.current = view;
  }, [layout, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const shout = props.shout;
  useEffect(() => {
    const strength = shout && { chow: 0, pung: 1, kong: 1.4, hu: 2, zimo: 2 }[shout.call];
    if (!strength || !animate || prefersReducedMotion()) return;
    const win = strength === 2; // nothing lands for a win: it goes with the word itself
    handle.current?.hit(strength, win ? 180 : HOLD_MS + FLIGHT_MS);
  }, [shout?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // What you touched: the stack to draw from (with room for a thumb), or somebody's flowers and sets.
  function touch(e: MouseEvent<HTMLDivElement>) {
    if (!layout || !view) return;
    const box = e.currentTarget.getBoundingClientRect();
    const near = (p: { x: number; y: number }) => Math.hypot(p.x - (e.clientX - box.left), p.y - (e.clientY - box.top));
    const shown = layout.pieces.filter(p => p.key[0] === 'f' || p.key[0] === 'm').map(p => ({ seat: Number(p.key[1]), d: near(toScreen(view, p)) })).sort((a, b) => a.d - b.d)[0];
    const stack = glowNext ? near(layout.next) : Infinity;
    if (stack < 64 && stack <= (shown?.d ?? Infinity)) props.onDraw?.();
    else if (shown && shown.d < 30) props.onSeat?.(shown.seat);
  }

  return (
    <div className="relative w-full h-full overflow-hidden table-room" onClick={touch}>
      <TableSummary {...props} />
      <div ref={host} aria-hidden="true" className="absolute inset-0 table-host [&>canvas]:absolute [&>canvas]:inset-0 [&>canvas]:w-full [&>canvas]:h-full" />
      {glowNext && layout && (
        <div aria-hidden="true" className="wall-next-3d pointer-events-none absolute" style={{ left: layout.next.x, top: layout.next.y, width: Math.max(20, layout.next.w), height: Math.max(20, layout.next.h) }} />
      )}
      {layout?.thrown && layout.thrown.seat !== state.humanSeat && (
        <ThrowLine key={props.lastIdx} {...layout.thrown} name={props.seatName(layout.thrown.seat)} delay={animate ? FLIGHT_MS : 0} />
      )}
      {layout && children?.(layout.anchors)}
    </div>
  );
}

/** From whoever just threw to the tile they threw. It stays until the next throw. */
function ThrowLine({ x, y, w, h, side, from, name, delay }: NonNullable<TableLayout['thrown']> & { name: string; delay: number }) {
  // A gentle curve that stops at the tile's edge, so its face stays clear.
  const bend = { x: (from.x + x) / 2, y: (from.y + y) / 2 - (side === 'top' ? 0 : 22) };
  const dx = bend.x - x, dy = bend.y - y, far = Math.hypot(dx, dy) || 1;
  const t = Math.min(w / 2 / Math.max(0.01, Math.abs(dx)), h / 2 / Math.max(0.01, Math.abs(dy))) + 3 / far;
  const tip = { x: x + dx * t, y: y + dy * t }, u = { x: dx / far, y: dy / far };
  const wing = (k: number) => `${tip.x + u.x * 10 + u.y * 6 * k} ${tip.y + u.y * 10 - u.x * 6 * k}`;
  const line = `M${from.x} ${from.y}Q${bend.x} ${bend.y} ${tip.x + u.x * 8} ${tip.y + u.y * 8}`;
  return (
    <div aria-hidden="true" className="throw-line pointer-events-none absolute inset-0" style={{ animationDelay: `${delay}ms` }}>
      <svg className="absolute inset-0 w-full h-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={line} stroke="#1b120c" strokeOpacity="0.55" strokeWidth="5" />
        <path d={line} stroke="#f4c76a" strokeWidth="2.5" />
        <path d={`M${tip.x} ${tip.y}L${wing(1)}L${wing(-1)}Z`} fill="#f4c76a" stroke="#1b120c" strokeOpacity="0.55" />
      </svg>
      <span
        className={`absolute whitespace-nowrap rounded-full bg-[#f4c76a] px-2 font-bold text-[#1b120c] ${side === 'top' ? 'text-[11px] leading-4' : 'text-[10px] leading-[14px]'}`}
        style={{ left: from.x, top: from.y, transform: `translate(-50%, -50%)${side === 'left' ? ' rotate(-90deg)' : side === 'right' ? ' rotate(90deg)' : ''}` }}
      >{name}</span>
    </div>
  );
}

/** The same table in words, for screen readers (the 3D scene itself is a picture). */
function TableSummary({ state, seatName, handCount }: TableProps) {
  return (
    <div className="sr-only">
      <p>{WIND_EN[state.prevailingWind]} round. {state.wall.length} tiles left in the wall.</p>
      <ul>
        {[0, 1, 2, 3].map(seat => {
          const thrown = state.discardLog.filter(d => d.player === seat).map(d => tileName(d.tile));
          const sets = state.melds[seat].map(m => `${m.type} of ${tileName(tileToIndex(m.tiles[0]))}`);
          return (
            <li key={seat}>
              {seat === state.humanSeat ? 'You' : seatName(seat)}
              {seat === state.dealerSeat ? ', the dealer' : ''}{seat === FIRST_DEALER ? ', first dealer' : ''}
              {state.currentPlayer === seat ? ', playing now' : ''}.
              {' '}{handCount(seat)} tiles in hand, {state.flowers[seat].length} flowers.
              {sets.length ? ` Shown: ${sets.join(', ')}.` : ''}
              {' '}Thrown: {thrown.length ? thrown.join(', ') : 'nothing yet'}.
            </li>
          );
        })}
      </ul>
    </div>
  );
}
