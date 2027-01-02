// The winning hand, turned over tile by tile, then its score added up line by line. Shown before the
// results for whoever won; the notes only climb when it is you. Tap to skip.
import { useEffect, useState } from 'react';
import { type GameState, type scoreWinForSeat } from '@mahjongkaki/game';
import { tileToIndex } from '@mahjongkaki/engine';
import { TileFace } from './TileFace';
import { sound } from '../../lib/sound';

/** Every tile of the winning hand in the order it is turned over: sets on the table, the hand, then the one that won it. */
export function revealOrder(state: GameState, seat: number, last: number): number[] {
  const hand = [...state.hands[seat]].sort((a, b) => a - b);
  const at = hand.indexOf(last);
  if (at >= 0) hand.splice(at, 1);
  return [...state.melds[seat].flatMap(m => m.tiles.map(t => tileToIndex(t))), ...hand, last];
}

interface Props {
  tiles: number[];
  scoring: NonNullable<ReturnType<typeof scoreWinForSeat>>;
  title: string;
  mine: boolean;
  onDone: () => void;
}

export function WinReveal({ tiles, scoring, title, mine, onDone }: Props) {
  const [step, setStep] = useState(0);
  const lines = scoring.elements, turned = Math.min(step, tiles.length), counted = Math.max(0, step - tiles.length);
  const sum = lines.slice(0, counted).reduce((n, e) => n + e.tai, 0), total = Math.min(scoring.cappedTai, sum);

  useEffect(() => {
    if (step === tiles.length + lines.length) { const id = setTimeout(onDone, 900); return () => clearTimeout(id); }
    const wait = step === 0 ? 350 : step < tiles.length - 1 ? (mine ? 95 : 60) : step === tiles.length - 1 ? 420 : step === tiles.length ? 500 : 340; // a held breath before the last tile
    const id = setTimeout(() => {
      if (step < tiles.length) sound.reveal(Math.floor((step * 9) / tiles.length) + (step === tiles.length - 1 ? 2 : 0), mine);
      else sound.score(4 + step - tiles.length, mine);
      setStep(step + 1);
    }, wait);
    return () => clearTimeout(id);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <button type="button" onClick={onDone} aria-label={`${title}, ${scoring.cappedTai} tai. Skip to the results`} className="card w-full p-5 text-center block">
      <span className={`block text-2xl font-bold mb-4 ${mine ? 'text-emerald-400' : 'text-slate-200'}`}>{title}</span>
      <span className="flex flex-wrap justify-center gap-1 mx-auto max-w-[300px]">
        {tiles.map((t, i) => (
          <span key={i} className={`flip ${i < turned ? 'flip-up' : ''} ${i === tiles.length - 1 ? 'flip-last' : ''}`}>
            <span className="flip-face flip-front"><TileFace index={t} size="sm" /></span>
            <span className="flip-face flip-back" />
          </span>
        ))}
      </span>
      <span className={`block mt-4 text-6xl font-extrabold tabular-nums ${counted || step === tiles.length + lines.length ? '' : 'invisible'}`}>
        <span key={total} className="inline-block anim-win gold-foil">{total}</span><span className="text-xl font-semibold gold-foil"> tai</span>
      </span>
      <span className="block mt-3 mx-auto max-w-[300px]" style={{ minHeight: `${lines.length * 26}px` }}>
        {lines.slice(0, counted).map((e, i) => (
          <span key={i} className="anim-rise flex justify-between text-[15px] leading-[26px]">
            <span className="text-slate-200">{e.name} <span className="text-slate-400">{e.nameZh}</span></span>
            <span className="text-amber-400 font-semibold">+{e.tai}</span>
          </span>
        ))}
      </span>
      <span className="block mt-3 text-xs text-slate-400">{sum > total ? `Capped at ${total} tai · ` : ''}Tap to skip</span>
    </button>
  );
}
