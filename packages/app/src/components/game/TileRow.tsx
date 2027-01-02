import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { dropTarget, type Slot } from '../../lib/arrange';
import { indexToTile } from '@mahjongkaki/engine';
import { tileLabelLong } from '../../lib/tile-labels';
import { TileFace } from './TileFace';

interface TileRowProps {
  tiles: number[];
  onTileClick?: (tile: number, index: number) => void;
  /** Drag a tile up and let go above the hand to "throw" (discard) it. */
  onThrow?: (tile: number, index: number) => void;
  /** Drag a tile to another place in the hand. The parent keeps the order (pass sortTiles={false}). */
  onMove?: (from: number, to: number) => void;
  selectedTiles?: Set<number>;
  size?: 'sm' | 'md' | 'lg';
  sortTiles?: boolean;
  /** Stagger the entrance like a deal. Default true. */
  animateEntrance?: boolean;
  /** Tile value just drawn — marked in gold, with a one-shot settle. */
  drawnTile?: number;
  /** Corner numbers on suit tiles: undefined follows the setting, false hides, true forces. */
  tag?: boolean;
  /** One line that never wraps (sideways phone): tiles shrink a little on narrow screens. */
  nowrap?: boolean;
  /** The coach's pick: one copy gets a green foot. */
  hintTile?: number;
}

const THROW_DISTANCE = 52; // px above the top row to commit a discard
const TAP_SLOP = 8;

export function TileRow({
  tiles,
  onTileClick,
  onThrow,
  onMove,
  selectedTiles,
  size = 'md',
  sortTiles = true,
  animateEntrance = true,
  drawnTile,
  tag,
  nowrap,
  hintTile,
}: TileRowProps) {
  const displayTiles = sortTiles ? [...tiles].sort((a, b) => a - b) : tiles;
  const sizeClass = size === 'sm' ? 'w-9 h-12' : size === 'lg' ? 'w-14 h-[78px]'
    : nowrap ? 'w-[min(46px,6.3vw)] h-[min(68px,9.3vw)]' : 'w-[46px] h-[68px]'; // 46px: 7 a row on a 375px phone

  const start = useRef<{ idx: number; x: number; y: number; slots: Slot[]; moved?: boolean } | null>(null);
  const [drag, setDrag] = useState<{ idx: number; dx: number; dy: number; slots: Slot[] } | null>(null);
  // The frame a tile is put down in: everything is already where it should be, so nothing may glide.
  const [settling, setSettling] = useState(false);
  const draggable = Boolean(onThrow || onMove);
  const target = drag && dropTarget(drag.slots, drag.idx, drag.dx, drag.dy, THROW_DISTANCE);

  // The hand changed under your finger (a call, the next hand): that drag no longer means anything.
  const held = displayTiles.join();
  useEffect(() => { start.current = null; setDrag(null); }, [held]);

  /** How far tile i steps aside to show where the dragged one would go. */
  const shift = (i: number): Slot | null => {
    if (!drag || !onMove || typeof target !== 'number' || i === drag.idx) return null;
    const to = i > drag.idx && i <= target ? i - 1 : i < drag.idx && i >= target ? i + 1 : i;
    return to === i ? null : { x: drag.slots[to].x - drag.slots[i].x, y: drag.slots[to].y - drag.slots[i].y };
  };

  const seen = new Map<number, number>();

  return (
    <div className={`flex gap-1 ${nowrap ? 'flex-nowrap' : 'flex-wrap'}`}>
      {displayTiles.map((tile, i) => {
        // Keyed by tile, not slot: otherwise the next tile inherits a thrown tile's
        // element and slides back from where the drag released.
        const copy = seen.get(tile) ?? 0;
        seen.set(tile, copy + 1);
        const isSelected = selectedTiles?.has(i);
        // Only the tile you just drew, not every copy of it you hold.
        const isDrawn = tile === drawnTile && i === displayTiles.lastIndexOf(tile);
        const dragging = drag?.idx === i;
        const willThrow = dragging && onThrow && target === 'throw';
        const aside = shift(i);

        const handlers = draggable
          ? {
              onPointerDown: (e: ReactPointerEvent) => {
                const el = e.currentTarget as HTMLElement;
                el.setPointerCapture?.(e.pointerId);
                const slots = [...el.parentElement!.children].map(c => ({ x: (c as HTMLElement).offsetLeft, y: (c as HTMLElement).offsetTop }));
                start.current = { idx: i, x: e.clientX, y: e.clientY, slots };
              },
              onPointerMove: (e: ReactPointerEvent) => {
                const s = start.current;
                if (!s || s.idx !== i) return;
                if (Math.hypot(e.clientX - s.x, e.clientY - s.y) >= TAP_SLOP) s.moved = true;
                setDrag({ idx: i, dx: e.clientX - s.x, dy: e.clientY - s.y, slots: s.slots });
              },
              onPointerUp: (e: ReactPointerEvent) => {
                const s = start.current; // ref = source of truth for the release check
                start.current = null;
                setDrag(null);
                if (!s || s.idx !== i) return;
                const dx = e.clientX - s.x, dy = e.clientY - s.y;
                const to = dropTarget(s.slots, i, dx, dy, THROW_DISTANCE);
                if (to === 'throw') onThrow?.(tile, i);
                else if (to !== i) { if (onMove) { setSettling(true); window.setTimeout(() => setSettling(false), 60); onMove(i, to); } }
                else if (!s.moved && Math.hypot(dx, dy) < TAP_SLOP) onTileClick?.(tile, i);
              },
              onPointerCancel: () => { start.current = null; setDrag(null); },
              onKeyDown: (e: KeyboardEvent) => {
                const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : -1;
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTileClick?.(tile, i); }
                else if (onMove && to >= 0 && to < displayTiles.length) {
                  const row = e.currentTarget.parentElement!;
                  onMove(i, to);
                  window.setTimeout(() => (row.children[to] as HTMLElement | undefined)?.focus());
                }
              },
            }
          : { onClick: () => onTileClick?.(tile, i) };

        return (
          <button
            key={`${tile}:${copy}`}
            type="button"
            aria-label={tileLabelLong(indexToTile(tile))}
            {...handlers}
            style={{
              backgroundImage: 'linear-gradient(to bottom, #FBF4E4 0%, #F1E7D2 55%, #E4D2AC 100%)',
              animationDelay: animateEntrance ? `${Math.min(i, 14) * 32}ms` : undefined,
              touchAction: draggable ? 'none' : undefined,
              ...(dragging
                ? { transform: `translate(${drag!.dx}px, ${drag!.dy}px) scale(1.06)`, transition: 'none', zIndex: 20 }
                : aside ? { transform: `translate(${aside.x}px, ${aside.y}px)` } : null),
            }}
            className={`${sizeClass} relative rounded-[7px] flex items-center justify-center overflow-hidden tile-sheen
              border border-[#C6AE84] shadow-tile will-change-transform ${dragging || settling ? '' : 'transition-transform duration-150 ease-out'}
              ${animateEntrance ? 'anim-tile' : ''}
              ${isDrawn && animateEntrance ? 'anim-draw' : ''}
              ${willThrow ? 'ring-2 ring-emerald-400 shadow-tile-up' : isSelected ? '-translate-y-1.5 ring-2 ring-amber-400 shadow-tile-up' : ''}
              ${isDrawn && !isSelected ? 'ring-2 ring-amber-400/70' : ''}
              ${draggable ? 'cursor-grab' : onTileClick ? 'cursor-pointer active:[transform:perspective(560px)_rotateX(24deg)_scale(0.94)]' : 'cursor-default'}
            `}
          >
            <TileFace index={tile} size={size} tag={tag} />
            {tile === hintTile && i === displayTiles.indexOf(tile) && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[5px] bg-emerald-500" />}
          </button>
        );
      })}
    </div>
  );
}
