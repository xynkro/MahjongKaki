// What one player has laid out for everyone to see: flowers and animals, large enough to read, and
// their sets. The game carries on behind it, so it never covers your own hand.
import { type GameState } from '@mahjongkaki/game';
import { tileToIndex, type BonusTile } from '@mahjongkaki/engine';
import { AnimalArt, FlowerArt } from '../BonusArt';
import { bonusLabel } from '../../lib/table-events';
import { TileRow } from './TileRow';

export function BonusPicture({ tile, className }: { tile: BonusTile; className: string }) {
  if (tile.kind === 'animal') return <AnimalArt animal={tile.animal} className={className} />;
  return <FlowerArt tile={tile.kind === 'flower' ? { kind: 'flower', name: tile.flower } : { kind: 'season', name: tile.season }} className={className} />;
}

export function SeatSheet({ state, seat, title, name, onClose }: {
  state: GameState; seat: number; title: string; name: (seat: number) => string; onClose: () => void;
}) {
  const bonus = state.flowers[seat];
  const sets = state.melds[seat];
  return (
    <div className="absolute inset-0 z-[35] flex items-center justify-center bg-black/45 p-2" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="seat-sheet-title"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
        className="card anim-pop flex max-h-full w-full max-w-[430px] flex-col p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="seat-sheet-title" className="min-w-0 truncate text-[17px] font-semibold text-ink">{title}{seat === state.dealerSeat && <span className="text-mute font-normal"> · dealer 庄</span>}</h2>
          <button type="button" autoFocus onClick={onClose} className="btn-ghost min-h-[40px] shrink-0 rounded-lg px-4 text-sm font-semibold">Close</button>
        </div>
        <div className="mt-2 min-h-0 overflow-y-auto">
          {bonus.length === 0 ? <p className="text-sm text-mute">No flowers or animals yet.</p> : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(74px,1fr))] gap-x-2 gap-y-2.5">
              {bonus.map((b, i) => {
                const l = bonusLabel(state, seat, b, name);
                return (
                  <li key={i} className="text-center leading-tight">
                    <span className={`mx-auto block h-[78px] w-[56px] rounded-[7px] border p-0.5 ${l.scores ? 'border-amber-400 ring-2 ring-amber-400/70' : 'border-[#C6AE84]'}`} style={{ backgroundImage: 'linear-gradient(to bottom, #FBF4E4, #E4D2AC)' }}>
                      <BonusPicture tile={b} className="h-full w-full" />
                    </span>
                    <span className="mt-1 block text-[12.5px] font-semibold text-ink">{l.title}</span>
                    <span className={`block text-[11.5px] ${l.scores ? 'font-semibold text-accent' : 'text-mute'}`}>{l.worth}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {sets.length > 0 && (
            <>
              <h3 className="section-title mb-1.5 mt-3">Sets on the table</h3>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {sets.map((m, i) => <TileRow key={i} tiles={m.tiles.map(tileToIndex)} size="sm" sortTiles={false} animateEntrance={false} />)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
