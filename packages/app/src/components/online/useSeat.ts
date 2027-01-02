import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameState, GameAction, WallTile } from '@mahjongkaki/game';
import { FRAME_MS, type FrameView, type SeatView } from '@mahjongkaki/online';
import { comeBack, playMove, tickRoom, watchSeat } from '../../lib/online-client';
import { isFresh } from '../../lib/table-events';
import { getDisplay } from '../../lib/display';

// Past this many unplayed frames (phone was asleep) jump to the end rather than replay a whole hand.
const MAX_REPLAY = 8;
// Too little of the deal left to be worth starting (this phone joined or woke up late).
const MIN_DEAL_MS = 4000;

function hydrate(f: FrameView, prev: GameState | null): GameState {
  const { wallCount, deadCount = 0, ...open } = f.game;
  const lastDraw = open.lastDraw && prev?.lastDraw
    && prev.lastDraw.player === open.lastDraw.player && prev.lastDraw.tile === open.lastDraw.tile
    ? prev.lastDraw // GameBoard flashes on a new object; JSON hands us one every frame
    : open.lastDraw;
  return { ...open, lastDraw, wall: new Array<WallTile>(wallCount), deadWall: new Array<WallTile>(deadCount) };
}

export interface Seat {
  /** Latest server word on the room. Stage changes wait for the replay, so a win isn't announced early. */
  view: SeatView | null;
  game: GameState | null;
  actions: GameAction[];
  secondsLeft: number | null;
  error: string | null;
  lost: boolean;
  /** The wall, dice and deal are showing: news waits in the queue until endDeal. */
  dealing: boolean;
  endDeal: () => void;
  move: (action: GameAction) => void;
  back: () => void;
  clearError: () => void;
}

export function useSeat(code: string, seat: number): Seat {
  const [view, setView] = useState<SeatView | null>(null);
  const [frame, setFrame] = useState<{ game: GameState; actions: GameAction[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [clock, setClock] = useState<{ deadline: number; left: number } | null>(null);
  const [dealing, setDealing] = useState(false);

  const queue = useRef<FrameView[]>([]);
  const pendingView = useRef<SeatView | null>(null);
  const shownSeq = useRef(0);
  const lastGame = useRef<GameState | null>(null);
  const lastServerFrame = useRef<FrameView | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dealTimer = useRef<ReturnType<typeof setTimeout> | null>(null); // set while the deal is showing
  const dealtHand = useRef(0); // the last hand whose deal was shown or passed over
  const clockOffset = useRef(-Infinity);
  const inFlight = useRef<object | null>(null); // the move being sent: only that one may undo itself or unlock the hand

  const show = useCallback((f: FrameView) => {
    const game = hydrate(f, lastGame.current);
    lastGame.current = game;
    lastServerFrame.current = f;
    if (f.seq > shownSeq.current) inFlight.current = null; // the table has moved on from the move we sent
    shownSeq.current = f.seq;
    setFrame({ game, actions: f.actions });
  }, []);

  const pump = useCallback(() => {
    timer.current = null;
    const next = queue.current.shift();
    if (next) {
      show(next);
      // Hold the last frame a beat before a result screen replaces the table.
      const hold = queue.current.length > 0 || pendingView.current?.stage === 'result';
      // Catching up after the deal or a nap: move along.
      timer.current = setTimeout(pump, hold ? (queue.current.length > 3 ? FRAME_MS / 2.5 : FRAME_MS) : 0);
      return;
    }
    if (pendingView.current) setView(pendingView.current);
  }, [show]);

  const endDeal = useCallback(() => {
    if (!dealTimer.current) return;
    clearTimeout(dealTimer.current);
    dealTimer.current = null;
    setDealing(false);
    if (queue.current.length > MAX_REPLAY) queue.current = queue.current.slice(-1);
    timer.current ??= setTimeout(pump, FRAME_MS);
  }, [pump]);

  useEffect(() => {
    const unsub = watchSeat(code, seat, v => {
      if (!v) { setLost(true); return; }
      clockOffset.current = Math.max(clockOffset.current, v.serverNow - Date.now()); // news that came late reads low
      pendingView.current = v;
      // Only the end of a hand waits for the replay. A new hand has to replace the old result screen at once.
      if (v.stage !== 'result' && v.stage !== 'over') setView(v);
      if (v.stage === 'playing' && v.progress.handNo !== dealtHand.current) {
        dealtHand.current = v.progress.handNo;
        queue.current = []; // whatever is left of the last hand
        if (timer.current) { clearTimeout(timer.current); timer.current = null; }
        const left = (v.dealUntil ?? 0) - (Date.now() + clockOffset.current);
        if (getDisplay().showDeal && left > MIN_DEAL_MS && v.frames[0] && isFresh(v.frames[0].game)) {
          show(v.frames[0]);
          // Ends by the server's clock whatever happens to the animation: nothing may hold up the game.
          dealTimer.current = setTimeout(endDeal, left);
          setDealing(true);
        }
      }
      // Equal seq is the same frame restated (a vote landed, someone left): swap it without a beat.
      const fresh = v.frames.filter(f => f.seq >= shownSeq.current);
      const unseen = fresh.filter(f => f.seq > shownSeq.current);
      if (unseen.length === 0) {
        const same = fresh[fresh.length - 1];
        if (same) show(same);
        if (!timer.current) setView(v);
        return;
      }
      // A frame already waiting its turn may be restated (a vote landed): keep one copy, the newest.
      queue.current = [...queue.current.filter(q => !unseen.some(f => f.seq === q.seq)), ...unseen];
      if (dealTimer.current) return; // endDeal picks it up
      if (queue.current.length > MAX_REPLAY) queue.current = queue.current.slice(-1);
      if (!timer.current) pump();
    }, e => {
      // The read rule refuses a seat that isn't ours any more: the view was removed when we left.
      if ((e as { code?: string }).code === 'permission-denied') setLost(true);
      else setError('Lost touch with the room. Trying to reconnect…');
    });
    return () => {
      unsub();
      if (timer.current) clearTimeout(timer.current);
      if (dealTimer.current) clearTimeout(dealTimer.current);
      timer.current = dealTimer.current = null;
      dealtHand.current = 0;
      setDealing(false);
    };
  }, [code, seat, pump, show, endDeal]);

  // The clock: show the countdown, and once it runs out nudge the server, which checks for itself.
  const deadline = view?.deadline ?? null;
  useEffect(() => {
    if (deadline === null) return;
    let nudged = 0;
    const look = () => {
      const now = Date.now() + clockOffset.current;
      setClock({ deadline, left: Math.max(0, Math.ceil((deadline - now) / 1000)) });
      if (now >= deadline + 1000 && now - nudged > 5000) {
        nudged = now;
        tickRoom(code).catch(() => { /* retried next round */ });
      }
    };
    look();
    const id = setInterval(look, 500);
    return () => clearInterval(id);
  }, [deadline, code]);
  const secondsLeft = clock && clock.deadline === deadline ? clock.left : null; // never the last player's time

  const back = useCallback(() => { comeBack(code).catch(() => { /* retried on next visibility change */ }); }, [code]);

  // Coming back to the app means you're back at the table. This phone may not know yet that it was
  // marked away while it slept, so always say so; the server ignores it if you weren't.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') back(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [back]);

  const move = useCallback((action: GameAction) => {
    const cur = lastGame.current;
    if (!cur || inFlight.current || dealTimer.current) return;
    const sending = {};
    inFlight.current = sending;
    // Show your own move at once. The server's next frame replaces this either way.
    let optimistic = cur;
    if (action.type === 'discard') {
      const hand = [...cur.hands[seat]];
      hand.splice(hand.indexOf(action.tile), 1);
      optimistic = {
        ...cur,
        hands: cur.hands.map((h, s) => (s === seat ? hand : h)),
        discardLog: [...cur.discardLog, { tile: action.tile, player: seat }],
        phase: 'draw', // stops the hand taking a second throw
        currentPlayer: (seat + 1) % 4,
      };
    } else if (cur.phase === 'claim') {
      optimistic = { ...cur, pendingClaims: [] };
    }
    lastGame.current = optimistic;
    setFrame({ game: optimistic, actions: [] });

    const settled = (ok: boolean) => {
      if (inFlight.current !== sending) return;
      inFlight.current = null;
      if (!ok && lastServerFrame.current) show(lastServerFrame.current);
    };
    playMove(code, action, shownSeq.current)
      .then(r => settled(r.applied))
      .catch(() => {
        if (inFlight.current === sending) setError('That move did not reach the table. Try again.');
        settled(false);
      });
  }, [code, seat, show]);

  return {
    view,
    game: frame?.game ?? null,
    actions: frame?.actions ?? [],
    secondsLeft,
    error,
    lost,
    dealing,
    endDeal,
    move,
    back,
    clearError: () => setError(null),
  };
}
