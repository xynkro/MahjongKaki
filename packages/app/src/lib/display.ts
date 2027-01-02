// Display / accessibility preferences (separate from house rules). Persisted to
// localStorage; consumed by TileFace so beginner labels apply everywhere at once.
import { useSyncExternalStore } from 'react';

/** What is printed on tiles besides the Chinese: names and numbers, numbers only, or nothing. */
export type TileMode = 'beginner' | 'numbers' | 'classic';
export interface DisplayConfig {
  tileMode: TileMode;
  /** Tap underlined terms (Tai, Shooter…) to see a plain-English definition. */
  tooltips: boolean;
  /** Play vs AI: suggest a throw on your turn, with a one-line reason. */
  coach: boolean;
  /** Play vs AI with pretend money on the name plates instead of points. Online, the host chooses. */
  money: boolean;
  /** On your turn, tap the wall to take your tile instead of it arriving by itself. */
  drawYourself: boolean;
  /** Show the wall being built, the dice and the deal at the start of each hand. */
  showDeal: boolean;
  /** Play: the table in perspective (walls, standing hands). Off = the flat rows view. */
  table3d: boolean;
  /** Play: one plain sentence saying whose turn it is and what to do next. */
  turnGuide: boolean;
}

const DEFAULT: DisplayConfig = { tileMode: 'beginner', tooltips: true, coach: true, money: true, drawYourself: true, showDeal: true, table3d: true, turnGuide: true };
const KEY = 'mk_display';

let cfg: DisplayConfig = load();
const listeners = new Set<() => void>();

function load(): DisplayConfig {
  try {
    const raw = localStorage.getItem(KEY);
    const saved = raw ? JSON.parse(raw) : {};
    // Play money became the default on 1 Jan 2027. Older saves hold the old default, not a choice.
    if (localStorage.getItem('mk_display_v') !== '2') { delete saved.money; localStorage.setItem('mk_display_v', '2'); }
    return { ...DEFAULT, ...saved };
  } catch {
    return DEFAULT;
  }
}
function emit() { listeners.forEach(l => l()); }

export function getDisplay(): DisplayConfig { return cfg; }

export function setDisplay<K extends keyof DisplayConfig>(key: K, value: DisplayConfig[K]): void {
  cfg = { ...cfg, [key]: value };
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
  emit();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function useDisplay(): DisplayConfig {
  return useSyncExternalStore(subscribe, getDisplay, getDisplay);
}
