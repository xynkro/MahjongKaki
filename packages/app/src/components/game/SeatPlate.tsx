// A player's name plate: face, wind, play money and what just changed. Also the shout that pops
// up beside them when they call.
import { type Wind } from '@mahjongkaki/engine';
import { formatCurrency } from '@mahjongkaki/engine';
import { type Call } from '../../lib/sound';
import { type Voice } from '../../lib/kaki';
import { points } from './Scoreboard';

/** What everyone is holding: match totals so far, and the value of one unit. Points has no purse. */
export interface Purse { totals: number[]; base: number; points: boolean }

/** Play money each player sits down with: 200 stakes, so $20 at 10¢ a tai. */
export const purseStart = (base: number) => 200 * base;

export function signed(n: number, inPoints: boolean): string {
  if (inPoints) return points(n);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatCurrency(Math.abs(n))}`;
}
/** What a player is holding now. It can go below zero: then they owe the table. */
export function holding(net: number, base: number): string {
  const v = Math.round((purseStart(base) + net) * 100) / 100;
  return `${v < 0 ? '−' : ''}${formatCurrency(Math.abs(v))}`;
}

const WIND_CHARS: Record<Wind, string> = { east: '東', south: '南', west: '西', north: '北' };
export type Mood = 'shout' | 'wince';

export function SeatPlate({ seat, name, wind, dealer, turn, voice, mood, net, purse, change, flowers, onOpen, className = '' }: {
  seat: number; name: string; wind: Wind; dealer: boolean; turn: boolean;
  /** Whose face to show. Left out for real people online. */
  voice?: Voice;
  mood?: Mood;
  /** This match so far, including anything paid on the spot this hand. */
  net: number;
  purse?: Purse;
  /** Just paid or received. */
  change?: number;
  /** Flowers and animals laid out so far. */
  flowers: number;
  /** Show what this player has on the table. */
  onOpen: () => void;
  className?: string;
}) {
  const face = voice && voice !== 'you';
  const money = purse && (purse.points ? signed(net, true) : `${holding(net, purse.base)}, ${signed(net, false)} this match`);
  return (
    <button type="button" onClick={onOpen} aria-label={`${name}${dealer ? ', the dealer' : ''}${money ? `, ${money}` : ''}: ${flowers} flowers and animals. See what they have.`} data-seat-plate={seat} className={`seat-plate ${turn ? 'seat-plate-on' : ''} ${className}`}>
      {dealer && <span aria-hidden="true" className="seat-banker">庄</span>}
      <div
        aria-hidden="true"
        className={`seat-face ${mood === 'shout' ? 'seat-face-shout' : ''}`}
        style={face ? {
          backgroundImage: `url(${import.meta.env.BASE_URL}art/kaki-${voice}.jpg)`,
          backgroundPosition: mood === 'shout' ? '50% 30%' : mood === 'wince' ? '100% 30%' : '0% 30%',
        } : undefined}
      >
        {!face && <span className="text-[19px] font-bold text-amber-50">{WIND_CHARS[wind]}</span>}
      </div>
      <div className="min-w-0 leading-none">
        <div className="flex items-center gap-1">
          {face && <span className="text-[13px] font-bold text-amber-200">{WIND_CHARS[wind]}</span>}
          <span className="truncate text-[12px] font-semibold text-amber-50">{name}</span>
        </div>
        {purse && (
          <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap tabular-nums">
            {!purse.points && <span className={`seat-holding text-[13px] font-bold text-amber-100 ${net > 0 ? 'seat-up' : net < 0 ? 'seat-down' : ''}`}>{holding(net, purse.base)}</span>}
            <span className={`${purse.points ? '' : 'seat-net'} text-[11px] font-semibold ${net > 0 ? 'text-emerald-300' : net < 0 ? 'text-red-300' : 'text-amber-100/50'}`}>{net === 0 ? (purse.points ? '0 pts' : '') : signed(net, purse.points)}</span>
            {flowers > 0 && <span className="text-[11px] font-semibold text-amber-300">✿{flowers}</span>}
          </div>
        )}
      </div>
      {change !== undefined && change !== 0 && (
        <span aria-hidden="true" className={`seat-change ${change > 0 ? 'bg-emerald-600' : 'bg-red-700'}`}>{signed(change, purse?.points ?? true)}</span>
      )}
    </button>
  );
}

const SHOUT: Record<Call, { zh: string; en: string }> = {
  chow: { zh: '吃', en: 'Chow!' }, pung: { zh: '碰', en: 'Pung!' }, kong: { zh: '杠', en: 'Kong!' },
  hu: { zh: '胡', en: 'Hu!' }, zimo: { zh: '自摸', en: 'Zimo!' },
};

export function CallSplash({ call, at }: { call: Call; at?: { x: number; y: number } }) {
  const big = call === 'hu' || call === 'zimo';
  return (
    <div aria-hidden="true" className={`call-splash ${big ? 'call-splash-big' : ''}`} style={at && !big ? { left: at.x, top: at.y } : { left: '50%', top: '45%' }}>
      <span className="call-zh">{SHOUT[call].zh}</span>
      <span className="call-en">{SHOUT[call].en}</span>
    </div>
  );
}
