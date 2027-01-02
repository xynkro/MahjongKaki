import { type ComponentProps } from 'react';
import { GameOptions } from './GameOptions';

/** Options over a game in progress. */
export function OptionsSheet({ onClose, ...options }: { onClose: () => void } & Omit<ComponentProps<typeof GameOptions>, 'inGame'>) {
  return (
    <div className="app-full z-50 bg-bg flex flex-col" role="dialog" aria-modal="true" aria-label="Game options">
      <div className="flex-1 overflow-y-auto px-4" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}>
        <div className="max-w-lg mx-auto pb-4">
          <h2 className="font-display text-[26px] text-ink mb-3">Options</h2>
          <GameOptions inGame {...options} />
        </div>
      </div>
      <div className="border-t border-line bg-surface px-4 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <button autoFocus onClick={onClose} className="btn-primary w-full max-w-lg mx-auto block h-12 rounded-xl text-[16px] font-semibold">Back to the game</button>
      </div>
    </div>
  );
}
