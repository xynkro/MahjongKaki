import { openingDraw, turnDraw } from '../../lib/draws';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, type MutableRefObject } from 'react';
import { coachDiscard, tileName } from '../../lib/coach';
import { useDisplay } from '../../lib/display';
import { type GameState, type GameAction, instantPayments, paymentUnits } from '@mahjongkaki/game';
import { tileToIndex, type Meld, type Wind, WINDS, formatCurrency } from '@mahjongkaki/engine';
import { arrange, moveTile } from '../../lib/arrange';
import { BonusPicture, SeatSheet } from './SeatSheet';
import { TileRow } from './TileRow';
import { TileFace } from './TileFace';
import { haptics, sound } from '../../lib/haptics';
import { useSoundOn, useMusic } from '../../lib/sound';
import { Table3D } from './Table3D';
import { SeatPlate, CallSplash, type Purse } from './SeatPlate';
import { PayFlight } from './ChipFlight';
import { useTableEvents } from './useTableEvents';
import { FIRST_DEALER, FLIGHT_MS, firstRow } from './table-layout';
import { turnGuide } from '../../lib/guide';
import { kakiAt, kakiNames } from '../../lib/kaki';
import { useImmersive, useLandscape } from '../../lib/immersive';
import { WallRing, useDealIntro, DiceFace, rollDice, dealtCount, breakSeat, wallUsage, totalTiles, type DealStep, type Dice } from './Wall';
import rosewood from '../../assets/rosewood.jpg';

const WIND_CHARS: Record<Wind, string> = { east: '東', south: '南', west: '西', north: '北' };
const WIND_EN: Record<Wind, string> = { east: 'East', south: 'South', west: 'West', north: 'North' };
const IVORY = 'linear-gradient(to bottom, #FBF4E4 0%, #F1E7D2 55%, #E4D2AC 100%)';

/** The last draw you have seen, with your kong and flower counts at that point. */
export interface Taken {
  draw: string; kongs: number; flowers: number;
  /** Part-way through a draw: bonus tiles already turned up. */
  tapped?: { draw: string; n: number };
  /** Part-way through replacing the flowers you were dealt: how many you have taken. */
  opening?: number;
}

interface GameBoardProps {
  state: GameState;
  availableActions: GameAction[];
  onDiscard: (tile: number) => void;
  onDeclareKong: (tile: number) => void;
  onTsumo: () => void;
  onQuit: () => void;
  /** Instant speed: tiles jump to their places and only your own news is announced. */
  instant?: boolean;
  /** What everyone is holding, shown on the name plates. */
  purse?: Purse;
  /** Online: who's in each seat. Without it, the three AI regulars. */
  seatNames?: string[];
  /** Online: whose move it is and the clock, in place of the turn guide. */
  statusText?: string;
  /** Online games with friends pass false: the coach is for practice against the AI only. */
  allowCoach?: boolean;
  /** Play the wall-building, dice and deal intro; the game waits until onDealDone. */
  dealIntro?: boolean;
  onDealDone?: () => void;
  /** Online: the server's roll, the same on every phone. The deal then plays through by itself. */
  dice?: Dice;
  /** Play vs AI: the Faster button (AI moves quicker; your own turns are never timed). */
  fast?: boolean;
  onToggleFast?: () => void;
  /** Play vs AI: saved with the game, so a draw still waiting in the wall is still waiting after a restart. */
  takenRef?: MutableRefObject<Taken | null>;
  /** Opens the game options (view, guide, coach…). */
  onOptions?: () => void;
}

function seatWind(seat: number, dealerSeat: number): Wind {
  return WINDS[(seat - dealerSeat + 4) % 4];
}

function meldToIndices(meld: Meld): number[] {
  return meld.tiles.map(t => tileToIndex(t));
}

function discDir(player: number, hs: number): string {
  if (player === hs) return 'disc-bottom';
  if (player === (hs + 2) % 4) return 'disc-top';
  if (player === (hs + 1) % 4) return 'disc-right';
  return 'disc-left';
}

const ivoryTile = 'relative rounded-[6px] flex items-center justify-center overflow-hidden border border-[#C6AE84] shadow-tile';

function sentenceCase(t: string) { return t.charAt(0).toUpperCase() + t.slice(1); }

/** The most recent throw, large, with who threw it in words. */
function LastThrown({ last, takenBy, who, wind, wallLeft, animCls }: {
  last: { tile: number; player: number } | null; takenBy: string | null; who: string; wind: string; wallLeft: number; animCls: string;
}) {
  return (
    <div className="shrink-0 flex items-center gap-3 rounded-lg bg-black/30 px-2.5 py-1 min-h-[80px]">
      {last ? (
        <>
          <div key={`${last.player}:${last.tile}:${wallLeft}`} className={animCls}>
            <div style={{ backgroundImage: IVORY }} className={`${ivoryTile} w-[52px] h-[72px] ring-[3px] ring-amber-400`}>
              <TileFace index={last.tile} size="lg" />
            </div>
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-[13px] text-amber-100/70">Just thrown by</div>
            <div className="text-[17px] font-bold text-amber-50 truncate">{wind} {who}</div>
            <div className="text-[15px] font-semibold text-amber-200">{sentenceCase(tileName(last.tile))}</div>
          </div>
        </>
      ) : takenBy ? (
        <div className="text-[16px] font-semibold text-amber-50 leading-snug">The last tile was taken by<br />{takenBy}</div>
      ) : (
        <div className="text-[15px] text-amber-100/70">Thrown tiles show up here</div>
      )}
      <div className="ml-auto self-start text-right text-[12px] leading-tight text-amber-100/70 shrink-0">
        <span className="block text-[17px] font-bold text-amber-50">{wallLeft}</span>left in<br />the wall
      </div>
    </div>
  );
}

/** One player's row: name, tiles in hand, flowers, their melds (outlined), then everything they have thrown. */
function PlayerRow({ state, seat, tiles, title, short, lastIdx, onOpen }: {
  state: GameState; seat: number; tiles: number; title: string; short: string; lastIdx: number; onOpen: () => void;
}) {
  const w = seatWind(seat, state.dealerSeat);
  const isCurrent = state.currentPlayer === seat;
  const thrown = state.discardLog.map((d, i) => ({ ...d, i })).filter(d => d.player === seat);
  const melds = state.melds[seat];
  return (
    <section
      data-seat={seat}
      className={`rounded-lg px-1.5 py-1 transition-colors duration-300 ${isCurrent ? 'bg-emerald-400/15 ring-2 ring-emerald-400/70' : 'bg-black/20'}`}
      aria-label={`${title}: ${thrown.length} thrown`}
    >
      <div className="flex flex-wrap gap-[3px] items-center">
        {/* Name chip, the same height as a tile, so a short row stays one line tall. */}
        <button type="button" aria-label={`${title}: see their flowers, animals and sets`} onClick={e => { e.stopPropagation(); onOpen(); }} className="h-[42px] min-w-[64px] max-w-[96px] mr-1 flex flex-col justify-center text-left leading-none">
          <div className="flex items-baseline gap-1 min-w-0">
            <span className={`text-[17px] font-bold ${isCurrent ? 'text-emerald-300' : 'text-amber-50'}`}>{WIND_CHARS[w]}</span>
            <span className={`text-[13px] font-semibold truncate ${isCurrent ? 'text-emerald-200' : 'text-amber-50/90'}`}>{short}</span>
            {seat === state.dealerSeat && <span className="shrink-0 rounded-full bg-[#e0ad3a] px-1 text-[11px] font-bold text-[#7d130b]" title="Dealer">庄</span>}
            {seat === FIRST_DEALER && <span className="shrink-0 rounded-sm bg-[#9c1f16] px-1 text-[11px] font-bold text-[#ffd88a]" title={`First dealer. ${WIND_EN[state.prevailingWind]} round`}>{WIND_CHARS[state.prevailingWind]}</span>}
          </div>
          <div className="mt-1 text-[11.5px] text-amber-100/65 whitespace-nowrap">
            {isCurrent ? <span className="font-semibold text-emerald-300">playing · </span> : null}{tiles} tiles
            {state.flowers[seat].length > 0 && <span className="text-amber-400"> ✿{state.flowers[seat].length}</span>}
          </div>
        </button>
        {melds.map((m, mi) => (
          <div key={`m${mi}`} className="flex gap-px rounded-md ring-2 ring-sky-300/80 p-px mr-1" title={`${m.type} shown`}>
            {meldToIndices(m).map((t, k) => (
              <div key={k} style={{ backgroundImage: IVORY }} className={`${ivoryTile} w-[30px] h-[42px]`}><TileFace index={t} size="sm" /></div>
            ))}
          </div>
        ))}
        {thrown.map(d => (
          <div key={d.i} style={{ backgroundImage: IVORY }} className={`${ivoryTile} w-[30px] h-[42px] ${d.i === lastIdx ? 'ring-[3px] ring-amber-400' : ''}`}>
            <TileFace index={d.tile} size="sm" />
          </div>
        ))}
        {melds.length === 0 && thrown.length === 0 && <span className="text-[12px] text-amber-100/50">nothing thrown yet</span>}
      </div>
    </section>
  );
}

/** A whole tile face at reading-line size: the small face, scaled down so nothing is cut off. */
function MiniTile({ tile, gold }: { tile: number; gold?: boolean }) {
  return (
    <span className={`relative h-[33px] w-[24px] shrink-0 overflow-hidden rounded-[4px] ${gold ? 'ring-2 ring-amber-400' : 'border border-[#C6AE84]'}`} style={{ backgroundImage: IVORY }}>
      <span className="absolute left-0 top-0 flex h-[48px] w-[36px] origin-top-left scale-[0.66] items-center justify-center"><TileFace index={tile} size="sm" /></span>
    </span>
  );
}

// Large centre-stage tile used by the draw flash.
function BigTile({ tile, cls }: { tile: number; cls: string }) {
  return (
    <div
      className={`relative overflow-hidden tile-sheen w-20 h-28 rounded-xl border-2 border-amber-400/80 shadow-tile-up ${cls}`}
      style={{ backgroundImage: IVORY }}
    >
      <div className="absolute inset-0 p-2 flex items-center justify-center"><TileFace index={tile} size="md" /></div>
    </div>
  );
}

const iconPath = {
  quit: 'M6 6l12 12M18 6 6 18',
  options: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  fast: 'M5 6l7 6-7 6zM13 6l7 6-7 6z',
};

function IconButton({ icon, label, onClick, pressed }: { icon: keyof typeof iconPath; label: string; onClick: () => void; pressed?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      className={`table-icon ${pressed && icon === 'fast' ? 'bg-amber-400 text-[#2a1a0c]' : 'bg-black/45 text-amber-100'}`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]"><path d={iconPath[icon]} /></svg>
    </button>
  );
}

export function GameBoard({
  state, availableActions, onDiscard, onDeclareKong, onTsumo, onQuit, instant = false, purse, seatNames, statusText, allowCoach = true,
  dealIntro = false, onDealDone, dice: sharedDice, fast, onToggleFast, onOptions, takenRef,
}: GameBoardProps) {
  useImmersive(true);
  const landscape = useLandscape();
  useMusic();
  const { coach, drawYourself, showDeal, table3d, turnGuide: guideOn } = useDisplay();
  const [noWebgl, setNoWebgl] = useState(false);
  const in3d = table3d && !noWebgl;
  const [rolled] = useState(rollDice);
  const dice = sharedDice ?? rolled;
  const soundOn = useSoundOn();
  const [selected, setSelected] = useState<{ tile: number; idx: number } | null>(null);

  const hs = state.humanSeat;
  const isHumanTurn = state.currentPlayer === hs && state.phase === 'discard';
  const names = seatNames ?? kakiNames(hs);
  const windOf = (seat: number) => seatWind(seat, state.dealerSeat);
  const seatTitle = (seat: number) => `${names[seat]} (${WIND_EN[windOf(seat)]})`;
  const seatCalled = (seat: number) => (seat === hs ? 'You' : names[seat]);

  // Draw it yourself: the engine has already drawn your tile (and replaced any flower). Everything
  // below shows the table as it was until you tap the wall to take it.
  const kongs = state.melds[hs].filter(m => m.type === 'kong').length;
  // Which draw this is, by value: online, every frame is a fresh copy of the same one.
  const drawKey = state.lastDraw ? `${state.lastDraw.player}:${state.lastDraw.tile}:${state.wall.length}:${kongs}` : '';
  const now: Taken = { draw: drawKey, kongs, flowers: state.flowers[hs].length };
  const [taken, setTaken] = useState<Taken>(takenRef?.current ?? now);
  const awaiting = drawYourself && isHumanTurn && state.lastDraw?.player === hs && drawKey !== taken.draw ? state.lastDraw : null;
  const markTaken = () => setTaken(now);
  useEffect(() => { if (!awaiting) markTaken(); }, [awaiting !== null, drawKey, kongs, state.flowers[hs].length]); // eslint-disable-line react-hooks/exhaustive-deps
  const newFlowers = awaiting ? state.flowers[hs].length - taken.flowers : 0;
  // A flower sends you back to the wall, so one draw can take several taps.
  const [tapped, setTapped] = useState(taken.tapped ?? { draw: '', n: 0 });
  const taps = tapped.draw === drawKey ? tapped.n : 0;
  const turn = turnDraw(kongs > taken.kongs, newFlowers, taps);

  // The deal, then your own flowers: you take each replacement yourself. Online the deal is timed, so it's done for you.
  const myBonus = state.flowers[hs].length;
  const [drawsStep] = useState(Boolean(dealIntro && drawYourself && !sharedDice && myBonus > 0));
  const [wholeDeal] = useState((showDeal || Boolean(sharedDice)) && taken.opening === undefined); // a resumed deal goes straight to your draws
  const intro = useDealIntro(dealIntro, state, state.flowers.some(f => f.length > 0), sharedDice && onDealDone, { show: wholeDeal, draws: drawsStep });
  const [openTaps, setOpenTaps] = useState(taken.opening ?? 0);
  useEffect(() => {
    if (takenRef) takenRef.current = { draw: taken.draw, kongs: taken.kongs, flowers: taken.flowers, tapped, opening: dealIntro && drawsStep ? openTaps : undefined };
  }, [taken, tapped, openTaps, dealIntro]); // eslint-disable-line react-hooks/exhaustive-deps
  const openAt = (n: number) => openingDraw(state.hands[hs], state.openingBonus?.[hs] ?? myBonus, myBonus, n);
  const opening = dealIntro && drawsStep && drawYourself ? openAt(openTaps) : null;
  const atDraws = dealIntro && intro.step === 'draws';
  const replacing = atDraws && opening !== null && opening.left > 0;
  const laid = !dealIntro || atDraws || intro.step === 'flowers'; // everyone's flowers are on the table
  useEffect(() => {
    if (!atDraws || replacing) return;
    const id = setTimeout(() => onDealDone?.(), instant ? 0 : 900); // a look at the last tile first
    return () => clearTimeout(id);
  }, [atDraws, replacing]); // eslint-disable-line react-hooks/exhaustive-deps

  const mustDraw = awaiting !== null || replacing;
  const fromBack = replacing || (awaiting !== null && turn.fromBack);
  const faceUp = opening ? opening.faceUp : myBonus - newFlowers + taps;
  const shown = useMemo<GameState>(
    () => (faceUp < myBonus ? { ...state, flowers: state.flowers.map((f, i) => (i === hs ? f.slice(0, faceUp) : f)) as GameState['flowers'] } : state),
    [state, faceUp, myBonus, hs],
  );
  const canAct = isHumanTurn && !awaiting && !dealIntro;

  const tip = useMemo(
    () => (allowCoach && coach && canAct ? coachDiscard(state.hands[hs], state.melds.flat(), state.discardLog) : null),
    // Recompute once per turn, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowCoach, coach, canAct, state.turnCount, state.hands[hs].length],
  );

  const usage = wallUsage(state);

  useEffect(() => { setSelected(null); }, [state.turnCount, state.phase, kongs, state.hands[hs].length]);

  // --- What just happened: knocks, shouts, flowers, money ---
  const inPoints = purse?.points ?? true;
  const base = purse?.base ?? 1;
  const live = useTableEvents(shown, {
    hold: dealIntro, quiet: instant, flight: in3d && !instant ? FLIGHT_MS / 1000 : 0, name: seatCalled,
    amount: units => (inPoints ? `${units * base} ${units * base === 1 ? 'point' : 'points'}` : formatCurrency(units * base)),
  });
  const net = useMemo(() => {
    const out = [...(purse?.totals ?? [0, 0, 0, 0])];
    if (!dealIntro) for (const p of instantPayments(shown)) paymentUnits(p).forEach((u, i) => { out[i] += u * base; });
    return out;
  }, [purse?.totals, base, shown, dealIntro]);

  // Deal sounds: tiles washed, walls going up, dice, four tiles at a time.
  useEffect(() => { if (dealIntro && intro.step === 'build') sound.shuffle(); if (dealIntro && intro.step === 'dice') sound.dice(); }, [dealIntro, intro.step]);
  useEffect(() => { if (dealIntro && intro.built && intro.built % 9 === 0) sound.stack(); }, [dealIntro, intro.built]);
  useEffect(() => { if (dealIntro && intro.step === 'deal' && intro.dealt > 0) sound.deal(); }, [dealIntro, intro.step, intro.dealt]);

  // Draw flash: a big look at your new tile before it joins the hand.
  const flashedDraw = useRef(taken.draw);
  const [drawFlash, setDrawFlash] = useState<{ tile: number; nonce: number } | null>(null);
  useEffect(() => {
    const ld = state.lastDraw;
    if (awaiting || drawKey === flashedDraw.current) return;
    flashedDraw.current = drawKey;
    if (ld?.player !== hs || instant || !isHumanTurn) return; // online, the AI may have drawn and thrown for you
    setDrawFlash(f => ({ tile: ld.tile, nonce: (f?.nonce ?? 0) + 1 }));
    sound.draw();
  }, [drawKey, awaiting !== null, hs, instant]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!drawFlash) return;
    const id = setTimeout(() => setDrawFlash(null), 820);
    return () => clearTimeout(id);
  }, [drawFlash]);

  function takeFromWall() {
    if (!mustDraw) return;
    haptics.tap();
    if (opening && replacing) {
      const after = openAt(openTaps + 1);
      setOpenTaps(openTaps + 1);
      if (after.again) sound.flower();
      else if (!instant) { setDrawFlash(f => ({ tile: after.tiles[after.tiles.length - 1], nonce: (f?.nonce ?? 0) + 1 })); sound.draw(); }
    } else if (taps < newFlowers) setTapped({ draw: drawKey, n: taps + 1 }); // that was a flower: it goes face up, and you draw again
    else markTaken();
  }

  // Upright, the call bar reaches over the table: measure how far, so your sets and flowers can move clear.
  const railRef = useRef<HTMLDivElement>(null);
  const [claimCover, setClaimCover] = useState(0);
  const canCall = state.phase === 'claim' && availableActions.length > 0 && state.pendingClaims.some(c => c.player === hs);
  const calling = !landscape && canCall;
  // The two moments the table waits for you.
  useEffect(() => { if (canCall) sound.chance(in3d && !instant ? FLIGHT_MS / 1000 + 0.12 : 0); }, [canCall, state.turnCount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mustDraw) sound.turn(); }, [mustDraw]);
  useLayoutEffect(() => {
    const bar = calling ? document.querySelector<HTMLElement>('.claim-sheet') : null;
    setClaimCover(bar && railRef.current ? Math.max(0, Math.round(railRef.current.getBoundingClientRect().top - bar.offsetTop) + 4) : 0);
  }, [calling]);

  // The latest throw. Skipped claims leave it in the pool; a claimed one leaves it, and then the
  // board says who took it instead of showing an older tile as if it were new.
  const prevDiscLen = useRef(state.discardLog.length);
  const [lastTaken, setLastTaken] = useState(false);
  useEffect(() => {
    const len = state.discardLog.length;
    if (len !== prevDiscLen.current) setLastTaken(len < prevDiscLen.current);
    prevDiscLen.current = len;
  }, [state.discardLog.length]);
  const lastIdx = state.discardLog.length - 1;
  const lastEntry = state.discardLog[lastIdx];
  const liveLast = lastEntry && !lastTaken ? lastEntry : null;

  const rightSeat = (hs + 1) % 4;
  const acrossSeat = (hs + 2) % 4;
  const leftSeat = (hs + 3) % 4;

  // Flat rows: keep the row of whoever just threw in view.
  const rowsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!lastEntry) return;
    const box = rowsRef.current;
    const row = box?.querySelector<HTMLElement>(`[data-seat="${lastEntry.player}"]`);
    if (!box || !row) return;
    const top = row.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      box.scrollTo({ top: Math.max(0, top + row.offsetHeight - box.clientHeight), behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [state.discardLog.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const kongActions = availableActions.filter(a => a.type === 'declare_kong');
  const canTsumo = availableActions.some(a => a.type === 'claim' && a.claimType === 'win');
  const drawnTile = canAct && state.lastDraw?.player === hs ? state.lastDraw.tile : undefined;

  // What your hand shows: during the deal, only the tiles dealt so far; while your draw is
  // waiting in the wall, everything except that tile.
  let myTiles = state.hands[hs];
  if (dealIntro) myTiles = (opening?.tiles ?? myTiles).slice(0, dealtCount(intro.dealt, hs, state.dealerSeat));
  else if (awaiting) {
    const at = myTiles.lastIndexOf(awaiting.tile);
    myTiles = at < 0 ? myTiles : [...myTiles.slice(0, at), ...myTiles.slice(at + 1)];
  }
  // Your own arrangement, once you have moved a tile. Each hand starts sorted.
  const [order, setOrder] = useState<number[] | null>(null);
  const arranged = arrange(order, myTiles);
  const held = arranged.join();
  useEffect(() => { setOrder(o => o && arranged); }, [held]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lookAt, setLookAt] = useState<number | null>(null); // whose flowers are open
  const visible = (seat: number) => (seat === hs ? myTiles.length : seatCount(seat) ?? state.hands[seat].length);
  const seatCount = (seat: number) => (dealIntro ? dealtCount(intro.dealt, seat, state.dealerSeat) : undefined);

  function throwTile(tile: number, idx: number) {
    if (!canAct) return;
    haptics.select();
    setOrder(o => o && o.filter((_, i) => i !== idx)); // that copy, not its twin elsewhere in the hand
    onDiscard(tile);
    setSelected(null);
  }
  function handleTileClick(tile: number, idx: number) {
    if (!canAct) return;
    if (selected?.idx === idx) { throwTile(tile, idx); return; }
    haptics.tap();
    setSelected({ tile, idx });
  }

  function rearrange(from: number, to: number) {
    haptics.tap();
    setSelected(null);
    setOrder(moveTile(arranged, from, to));
  }

  const wallProps = {
    front: dealIntro ? (laid ? usage.front : intro.dealt) : awaiting ? Math.max(0, usage.front - turn.frontLeft) : undefined,
    back: dealIntro ? (laid ? Math.max(0, usage.back - (opening?.left ?? 0)) : 0) : awaiting ? Math.max(0, usage.back - turn.backLeft) : undefined,
    built: dealIntro ? intro.built : undefined,
    showBreak: !dealIntro || intro.step !== 'build',
    glowNext: mustDraw,
    fromBack,
  };

  const splash = (anchors?: { x: number; y: number }[]) =>
    live.shout && <CallSplash key={live.shout.id} call={live.shout.call} at={anchors?.[live.shout.seat]} />;

  // In 3D the card keeps off the walls it is talking about: over the empty rail while they are built and
  // split, just above your hand while it is dealt. Flowers land round the edge, so then the middle is free.
  const dealSpot = !dealIntro || atDraws ? null : !in3d || intro.step === 'flowers' ? 'middle' : intro.step === 'deal' ? 'above' : 'rail';
  const dealCard = dealSpot && (
    <div
      className={`absolute z-40 flex justify-center ${dealSpot === 'middle' ? 'inset-0 items-center p-3' : 'inset-x-0 px-3 safe-x'}`}
      style={dealSpot === 'middle' ? undefined : { bottom: dealSpot === 'above' ? (landscape ? 76 : -48 /* over the empty status strip */) : 'calc(env(safe-area-inset-bottom) + 0.5rem)' }}
      onClick={e => e.stopPropagation()}
    >
      <DealCard
        wide={landscape && dealSpot !== 'middle'}
        step={intro.step as CardStep}
        state={state}
        dice={dice}
        ready={intro.ready}
        last={intro.last}
        names={names}
        auto={Boolean(sharedDice)}
        onNext={() => { haptics.tap(); if (intro.last) onDealDone?.(); else intro.next(); }}
        draws={opening?.left ?? 0}
        onSkip={() => { if (drawsStep) intro.toEnd(); else onDealDone?.(); }}
      />
    </div>
  );

  const seatSheet = lookAt !== null && !dealIntro && (
    <SeatSheet state={shown} seat={lookAt} title={seatTitle(lookAt)} name={seatCalled} onClose={() => setLookAt(null)} />
  );

  // The table itself: 3D (walls, standing hands, throws in front of each player) or the flat rows.
  const table = in3d ? (
    <div className="relative h-full">
      <Table3D
        state={shown}
        dice={dice}
        {...wallProps}
        handCount={visible}
        seatName={seatCalled}
        lastIdx={liveLast ? lastIdx : -1}
        compact={!landscape}
        hideFlowers={!laid}
        raise={claimCover}
        animate={!instant}
        shout={live.shout}
        onDraw={takeFromWall}
        onSeat={setLookAt}
        onFail={() => setNoWebgl(true)}
      >
        {splash}
      </Table3D>
      {(dealSpot === 'middle' || (dealSpot === 'above' && !landscape)) && dealCard}
      {seatSheet}
    </div>
  ) : (
    <div className="h-full table-frame">
     <div className="relative isolate h-full felt rounded-[0.85rem] overflow-hidden p-1.5">
        <div
          className={`relative h-full rounded-xl ${mustDraw ? 'cursor-pointer' : ''}`}
          onClick={mustDraw ? takeFromWall : undefined}
        >
         <WallRing state={shown} dice={dice} {...wallProps} />
         <div className="absolute inset-3.5 rounded-lg flex flex-col gap-1.5 min-h-0">
          {(!dealIntro || atDraws) && (
            <>
              <LastThrown
                last={liveLast}
                takenBy={lastTaken ? seatTitle(state.currentPlayer) : null}
                who={liveLast ? seatTitle(liveLast.player) : ''}
                wind={liveLast ? WIND_CHARS[windOf(liveLast.player)] : ''}
                wallLeft={state.wall.length + (awaiting && !fromBack ? 1 : 0)}
                animCls={liveLast && !instant ? discDir(liveLast.player, hs) : ''}
              />
              <div ref={rowsRef} className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1 pb-1">
                {[rightSeat, acrossSeat, leftSeat, hs].map(seat => (
                  <PlayerRow key={seat} state={shown} seat={seat} tiles={visible(seat)} title={seatTitle(seat)} short={seatCalled(seat)} lastIdx={lastIdx} onOpen={() => { haptics.tap(); setLookAt(seat); }} />
                ))}
              </div>
            </>
          )}
         </div>
        </div>
        {splash()}
        {dealCard}
        {seatSheet}
     </div>
    </div>
  );

  // --- One line that always says what to do or what just happened ---
  const strip = (() => {
    if (replacing && opening) return <span>{opening.again ? 'Another one! ' : ''}Replace your flowers: tap the glowing stack in the wall, {opening.left} to go.</span>;
    if (dealIntro) return null;
    if (live.notice) {
      return (
        <>
          {live.notice.tile && <BonusPicture tile={live.notice.tile} className="h-[31px] w-[23px] shrink-0 rounded-[4px]" />}
          <span className="text-amber-200">{live.notice.text}</span>
          {statusText && isHumanTurn && <span className="ml-auto shrink-0 pl-2 tabular-nums">{statusText}</span>}
        </>
      );
    }
    if (awaiting && taps > 0) return <span>{statusText ? `${statusText}. ` : ''}{shown.flowers[hs][faceUp - 1]?.kind === 'animal' ? 'An animal' : 'A flower'}! Tap the glowing stack in the wall to replace it.</span>;
    if (awaiting) return <span>{statusText ?? 'Your turn'}. Tap the glowing stack in the wall to draw a tile.</span>;
    if (statusText) return <span>{statusText}</span>;
    const urgent = canAct && (canTsumo || kongActions.length > 0);
    if (tip && !urgent) {
      return (
        <>
          <MiniTile tile={tip.tile} />
          <span><span className="text-amber-300">Coach: </span>{tip.text}</span>
        </>
      );
    }
    const line = guideOn && turnGuide(state, { awaiting: false, canTsumo: canAct && canTsumo, canKong: canAct && kongActions.length > 0, seatName: seatCalled });
    return line ? <span>{line}</span> : null;
  })();

  const btn = 'h-9 min-w-[72px] px-3.5 rounded-lg text-[14px] font-bold active:scale-95 shadow-lg';
  const actions = (
    <>
      {order && !mustDraw && <button onClick={() => { haptics.tap(); setSelected(null); setOrder(null); }} className="h-9 rounded-lg border border-amber-200/30 bg-black/45 px-3 text-[13px] font-semibold text-amber-100 active:scale-95">Sort</button>}
      {mustDraw && <button onClick={takeFromWall} className={`${btn} btn-primary anim-pop`}>Draw</button>}
      {canAct && selected && <button onClick={() => throwTile(selected.tile, selected.idx)} className={`${btn} btn-primary anim-pop`}>Throw</button>}
      {canAct && kongActions.map((a, i) => (
        <button key={i} onClick={() => { if (a.type === 'declare_kong') { haptics.select(); onDeclareKong(a.tile); } }} className={`${btn} bg-amber-600 text-white`}>Kong{kongActions.length > 1 && a.type === 'declare_kong' ? ` ${tileName(a.tile)}` : ''}</button>
      ))}
      {canAct && canTsumo && (
        <button onClick={() => { haptics.select(); onTsumo(); }} className={`${btn} anim-tsumo bg-red-600 text-white`}>Zimo!</button>
      )}
    </>
  );

  // The newest throw again beside your hand, so you never have to hunt for it.
  const lastChip = in3d && !dealIntro && (landscape || !canAct) && // upright, your own turn needs the room
     (liveLast || lastTaken) && (
    <div className="flex shrink-0 items-center gap-1.5 rounded-lg bg-black/40 py-0.5 pl-1 pr-2">
      {liveLast ? (
        <>
          <MiniTile tile={liveLast.tile} gold />
          <span className="max-w-[92px] leading-tight">
            <span className="block truncate text-[11px] text-amber-100/75">{seatCalled(liveLast.player)}</span>
            <span className="block truncate text-[12px] font-bold text-amber-100">{sentenceCase(tileName(liveLast.tile))}</span>
          </span>
        </>
      ) : <span className="py-2 pl-1 text-[12px] font-semibold text-amber-100">{state.currentPlayer === hs ? 'You took it' : `${names[state.currentPlayer]} took it`}</span>}
    </div>
  );
  const stripRow = (
    <div className="flex items-center gap-2">
      {lastChip}
      <div role="status" aria-live="polite" className={`flex min-w-0 flex-1 items-center gap-2 text-[12.5px] font-semibold leading-[1.25] text-amber-50 ${strip ? 'rounded-lg bg-black/40 px-2 py-0.5' : ''}`}>{strip}</div>
      <div className="flex shrink-0 gap-1.5">{actions}</div>
    </div>
  );

  const hand = (
    <TileRow
      tiles={arranged}
      sortTiles={false}
      animateEntrance={!order}
      onMove={dealIntro ? undefined : rearrange}
      onTileClick={canAct ? handleTileClick : undefined}
      onThrow={canAct ? throwTile : undefined}
      selectedTiles={canAct && selected ? new Set([selected.idx]) : undefined}
      drawnTile={drawnTile}
      hintTile={tip?.tile}
      nowrap={landscape}
    />
  );

  const controls = (
    <>
      <IconButton icon="quit" label="Leave the game" onClick={onQuit} />
      {onOptions && <IconButton icon="options" label="Options" onClick={() => { haptics.tap(); onOptions(); }} />}
      <IconButton icon={soundOn ? 'sound' : 'muted'} label="Sound" pressed={soundOn} onClick={() => { sound.setEnabled(!soundOn); sound.tap(); }} />
      {onToggleFast && <IconButton icon="fast" label="Faster" pressed={Boolean(fast)} onClick={() => { haptics.tap(); onToggleFast(); }} />}
    </>
  );

  const plate = (seat: number, className = '') => (
    <SeatPlate
      key={seat}
      seat={seat}
      name={seatCalled(seat)}
      wind={windOf(seat)}
      dealer={seat === state.dealerSeat}
      turn={dealIntro ? replacing && seat === hs : state.currentPlayer === seat && state.phase !== 'finished'}
      voice={seatNames ? undefined : kakiAt(seat, hs).voice}
      mood={live.moods[seat]}
      net={Math.round(net[seat] * 100) / 100}
      purse={purse}
      change={live.pays ? live.pays.units[seat] * base : undefined}
      flowers={laid ? shown.flowers[seat].length : 0}
      onOpen={() => { haptics.tap(); setLookAt(seat); }}
      className={className}
    />
  );
  const roundName = `${WIND_CHARS[state.prevailingWind]} ${WIND_EN[state.prevailingWind]} round`;
  const roundLeft = `${state.wall.length + (awaiting && !fromBack ? 1 : 0)} left`;

  const overlays = (
    <>
      {live.pays && <PayFlight moves={live.pays.moves} />}
      {/* Your own flower: the hero moment. The strip says what it is worth. */}
      {live.myBonus && (
        <div key={live.myBonus.id} aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="anim-bloom absolute w-40 h-40 rounded-full" style={{ background: 'radial-gradient(circle, rgba(201,162,75,0.55), transparent 65%)' }} />
          <div className="relative flex gap-2">
            {live.myBonus.tiles.map((b, i) => (
              <div key={i} className="anim-flower relative overflow-hidden tile-sheen w-[72px] h-[100px] rounded-lg border-2 border-amber-400 shadow-tile-up p-1" style={{ backgroundImage: IVORY, animationDelay: `${i * 90}ms` }}>
                <BonusPicture tile={b} className="w-full h-full" />
              </div>
            ))}
          </div>
        </div>
      )}
      {drawFlash && (
        <div key={`draw${drawFlash.nonce}`} className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center">
          <BigTile tile={drawFlash.tile} cls="anim-drawbig" />
        </div>
      )}
    </>
  );

  const wood = { background: `linear-gradient(rgba(20,8,4,0.35), rgba(20,8,4,0.6)), url(${rosewood}) center / 320px` };

  // Sideways phone: the table fills the screen, the hand runs along the bottom rail.
  if (landscape) {
    return (
      <div className="relative h-full overflow-hidden" style={wood}>
        <div className={`absolute inset-x-0 bottom-[112px] ${in3d ? 'top-0' : 'top-12 px-2'}`}>{table}</div>
        <div className="absolute inset-x-0 top-1 z-20 flex items-start justify-between safe-x pointer-events-none [&>*]:pointer-events-auto">
          <div className="flex items-center gap-1.5">{plate(leftSeat)}<div className="flex gap-1">{controls}</div></div>
          {!in3d && <span className="self-center truncate px-1 text-[11px] font-semibold text-amber-100/85">{WIND_CHARS[state.prevailingWind]} {WIND_EN[state.prevailingWind]} round · 庄 {seatCalled(state.dealerSeat)}</span>}
          <div className="flex items-center gap-1.5">{plate(acrossSeat)}{plate(rightSeat)}</div>
        </div>
        {in3d && (
          // Both at the left: your own sets and flowers can reach the right-hand end of this row.
          <div className="pointer-events-none absolute left-0 bottom-[114px] z-10 flex flex-col items-start gap-1 safe-x">
            <span className="rounded-lg bg-black/55 px-2 py-0.5 text-[11px] font-semibold leading-tight text-amber-100">{roundName}<br />{roundLeft}</span>
            {plate(hs, 'seat-plate-slim pointer-events-auto')}
          </div>
        )}
        <div className="absolute inset-x-0 bottom-[75px] z-30 safe-x">{stripRow}</div>
        <div className="table-rail absolute inset-x-0 bottom-0 z-20 h-[112px] flex items-end justify-center px-2 pb-1 pointer-events-none">
          <div className="min-w-0 pointer-events-auto">{hand}</div>
        </div>
        {dealSpot !== 'middle' && dealCard}
        {overlays}
      </div>
    );
  }

  return (
    <div className="relative flex flex-col h-full" style={{ ...wood, paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="flex items-center justify-between gap-2 px-2 pt-1.5">
        <div className="flex gap-1.5">{controls}</div>
        <span className="text-[12px] font-semibold text-amber-100/85">{roundName} · {roundLeft}</span>
      </div>
      <div className="grid grid-cols-4 gap-1 px-1 py-1.5">{[leftSeat, acrossSeat, rightSeat, hs].map(s => plate(s, 'seat-plate-tall'))}</div>
      <div className="relative flex-1 min-h-0">{table}</div>
      <div ref={railRef} className="table-rail px-1.5 pt-1.5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.5rem)' }}>
        <div className="min-h-[44px] mb-1.5 flex flex-col justify-center">{stripRow}</div>
        <div className="flex justify-center min-h-[140px] items-end"><div style={{ maxWidth: (order ? Math.max(Math.ceil(arranged.length / 2), arranged.length > 7 ? 0 : 7) : firstRow(myTiles)) * 50 }}>{hand}</div></div>
      </div>
      {dealSpot === 'rail' && dealCard}
      {overlays}
    </div>
  );
}

type CardStep = Exclude<DealStep, 'draws'>; // your draws have no card: the strip says what to do

function DealCard({ wide, draws, step, state, dice, ready, last, names, auto, onNext, onSkip }: {
  step: CardStep;
  state: GameState;
  dice: { a: number; b: number };
  ready: boolean;
  last: boolean;
  names: string[];
  /** Online: it moves on by itself, so keep the words short. */
  auto: boolean;
  /** Replacements you draw yourself next. */
  draws: number;
  /** Sideways: one low strip, words beside the buttons. */
  wide: boolean;
  onNext: () => void;
  onSkip: () => void;
}) {
  const hs = state.humanSeat;
  const d = dice.a + dice.b;
  const bs = breakSeat(dice, state.dealerSeat);
  const where = bs === hs ? 'your wall' : bs === (hs + 1) % 4 ? 'the wall on your right' : bs === (hs + 2) % 4 ? 'the wall opposite you' : 'the wall on your left';
  const dealerIsYou = state.dealerSeat === hs;
  const banker = dealerIsYou ? 'You are' : `${names[state.dealerSeat]} is`;
  const round = `${WIND_EN[state.prevailingWind]} round (${WIND_CHARS[state.prevailingWind]}). ${banker} the dealer (庄).`;
  const short: Record<typeof step, { title: string; body: string }> = {
    build: { title: 'Building the wall', body: round },
    dice: { title: 'Rolling the dice', body: `${dealerIsYou ? 'You roll' : `${names[state.dealerSeat]} rolls`} ${dice.a} and ${dice.b}, so ${d}. That splits ${where}.` },
    deal: { title: 'Dealing', body: 'Four tiles at a time from the split, then one more each. The dealer takes 14 and throws first.' },
    flowers: { title: 'Flowers and animals', body: 'They go face up, and each is replaced from the back of the wall. Tap a player to see theirs.' },
  };
  const long: Record<typeof step, { title: string; body: string }> = {
    build: {
      title: 'Building the wall',
      body: round + (totalTiles(state) === 148
        ? ' Each player stacks tiles two high in a wall in front of them. East and West build 19 stacks, South and North build 18. Yours is the one nearest you.'
        : ' Each player stacks tiles two high in a wall of 18 stacks in front of them. Yours is the one nearest you.'),
    },
    dice: {
      title: 'Rolling the dice',
      body: `${dealerIsYou ? 'You are the dealer and roll' : `${names[state.dealerSeat]} is the dealer and rolls`} ${dice.a} and ${dice.b}, so ${d}. Count ${d} players round the table, starting with the dealer as 1. That picks ${where}. Count ${d} stacks in from its right-hand end and split the wall there.`,
    },
    deal: {
      title: 'Dealing',
      body: `From the split, each player takes 4 tiles at a time, three times round, then 1 more each. The dealer takes one extra and starts with 14, so the dealer throws first. ${dealerIsYou ? 'That’s you.' : ''}`.trim(),
    },
    flowers: {
      title: 'Flowers and animals',
      body: 'Bonus tiles never stay in your hand. Each one goes face up beside you, and you take a replacement from the other end of the wall, behind the split. Tap a player to see what they have. Your own tiles you can drag sideways into any order.',
    },
  };
  const copy = auto ? short : long;
  return (
    <div className={`w-full rounded-xl bg-surface border border-line px-3 py-2 shadow-2xl anim-pop ${wide ? 'max-w-[720px] flex items-center gap-3' : 'max-w-[430px]'}`} role="status" aria-live="polite">
      {step === 'dice' && <div className={`flex justify-center ${wide ? 'gap-1.5 shrink-0' : 'mb-1.5 gap-3'}`}><DiceFace value={dice.a} /><DiceFace value={dice.b} /></div>}
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink"><span className="font-semibold text-accent">{copy[step].title}. </span>{copy[step].body}</p>
      <div className={`flex gap-2 ${wide ? 'shrink-0' : 'mt-1.5'}`}>
        <button onClick={onSkip} className="h-9 px-3 rounded-lg text-[13px] text-mute active:scale-95">Skip</button>
        {!auto && <button
          onClick={onNext}
          disabled={!ready}
          className="flex-1 h-9 px-4 whitespace-nowrap btn-primary rounded-lg text-[13px] font-semibold active:scale-[0.98] disabled:opacity-40"
        >
          {last ? 'Start playing' : step === 'flowers' && draws ? `Draw your ${draws === 1 ? 'replacement' : `${draws} replacements`}` : 'Next'}
        </button>}
      </div>
    </div>
  );
}
