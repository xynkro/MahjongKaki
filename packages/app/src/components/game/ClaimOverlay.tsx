import { type Claim } from '@mahjongkaki/game';
import { TileRow } from './TileRow';
import { haptics } from '../../lib/haptics';
import { useDisplay } from '../../lib/display';

interface ClaimOverlayProps {
  claims: Claim[];
  lastDiscardTile: number;
  onClaim: (claim: Claim) => void;
  onSkip: () => void;
  /** Coach advice for this decision (Play vs AI only). pick = index into claims, or null for Skip. */
  tip?: { pick: number | null; text: string } | null;
}

const LABEL: Record<string, string> = { win: 'Hu! (win)', kong: 'Kong', pung: 'Pung', chow: 'Chow' };
// What each call means, in a few words, for the turn guide.
const WHY: Record<string, string> = {
  win: 'You win!',
  kong: 'Four of a kind.',
  pung: 'Three of a kind.',
  chow: 'A run of three.',
};

export function ClaimOverlay({ claims, lastDiscardTile, onClaim, onSkip, tip }: ClaimOverlayProps) {
  const { turnGuide } = useDisplay();
  const chows = claims.filter(c => c.claimType === 'chow').length;
  const btn = `min-h-[46px] min-w-[76px] flex-1 px-3 rounded-xl text-[15px] font-bold leading-tight active:scale-95`;
  const pick = (on: boolean) => (on ? 'ring-2 ring-offset-2 ring-offset-[color:var(--surface)] ring-accent' : '');
  const why = (text: string) => turnGuide && <span className="mt-0.5 block text-[11px] font-normal leading-tight opacity-85">{text}</span>;
  return (
    <div className="claim-sheet anim-pop bg-surface" role="group" aria-label="Take this tile?">
      <div className="flex min-w-0 items-center gap-2">
        <TileRow tiles={[lastDiscardTile]} size="sm" sortTiles={false} animateEntrance={false} />
        <p className="text-[13px] leading-snug text-ink" role="status">
          {tip ? <><span className="font-semibold text-accent">Coach: </span>{tip.text}</> : <span className="text-[15px] font-semibold">Take this tile?</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {claims.map((claim, i) => (
          <button
            key={`${claim.claimType}-${i}`}
            onClick={() => { haptics.select(); onClaim(claim); }}
            className={`${btn} btn-primary ${pick(tip?.pick === i)}`}
          >
            {LABEL[claim.claimType] ?? claim.claimType}{claim.claimType === 'chow' && chows > 1 ? ` with ${claim.tilesFromHand.map(t => (t % 9) + 1).join(' and ')}` : ''}
            {why(WHY[claim.claimType])}
          </button>
        ))}
        <button onClick={() => { haptics.tap(); onSkip(); }} className={`${btn} btn-ghost ${pick(Boolean(tip && tip.pick === null))}`}>
          Skip
          {why('Let it go.')}
        </button>
      </div>
    </div>
  );
}
